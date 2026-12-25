/**
 * Web push in the browser: whether this device can receive push notifications, turning them on and off for the
 * signed-in account, and keeping GreenFarm's server in step with the browser. Module: pwa. Loaded only by the
 * notification settings (components/notifications/PushSettings.tsx), the question on entering
 * (components/pwa/PushQuestion.tsx), at sign-out, and at app start when push was turned on here before, so the
 * storefront never downloads it otherwise.
 *
 * Turning on (enablePush), always from a button press: asks the browser for permission (never on page load), reuses
 * the app's service worker (public/sw.js, registered by pwa/serviceWorker.ts), subscribes with PushManager using the
 * public VAPID key (VITE_VAPID_PUBLIC_KEY, which must equal the server's; userVisibleOnly), and sends the
 * subscription to the server, which ties it to the signed-in account. The private key never comes near the browser.
 *
 * Several accounts can use one browser's subscription (a customer account and a rider account); the browser's own
 * subscription is only removed when the last of them turns push off or signs out.
 */
import { runningInstalled } from './install';
import { chooseKey, keyBytes, keyText, PushError, type PushEnvironment } from './pushSupport';
export { pushSupport, PushError, type PushSupport } from './pushSupport';
import { pushMemory, savePushMemory } from './pushMemory';
import { ApiError } from '../frontApisRoute/client';
import { pushApi, type PushChoices, type PushStatus } from '../frontApisRoute/push';
import type { Account } from '../frontApisRoute/session';

export function browserEnvironment(): PushEnvironment {
  return {
    userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints ?? 0, installed: runningInstalled(),
    secure: window.isSecureContext, production: import.meta.env.PROD,
    serviceWorker: 'serviceWorker' in navigator, pushManager: 'PushManager' in window, notifications: 'Notification' in window,
  };
}

export const permission = (): NotificationPermission | 'unsupported' => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

/** The app's service worker; on a first visit it may still be starting, so wait a little for it. */
async function registration() {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing?.active) return existing;
  const ready = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000))]);
  if (!ready) throw new PushError('not-ready');
  return ready;
}

/** This browser's push subscription, if it has one. */
export async function currentSubscription() {
  try {
    const found = await navigator.serviceWorker.getRegistration('/');
    return (await found?.pushManager.getSubscription()) ?? null;
  } catch { return null; }
}

function remember(account: Account, endpoint: string) {
  const memory = pushMemory();
  savePushMemory({ accounts: [...new Set([...memory.accounts, account])], endpoint, checkedAt: Date.now() });
}
function forget(account: Account) {
  const memory = pushMemory();
  const accounts = memory.accounts.filter((item) => item !== account);
  savePushMemory({ ...memory, accounts });
  return accounts;
}

/** Turns push on for `account` in this browser. Call from a button press: it may ask the browser for permission. */
export async function enablePush(account: Account, status: Pick<PushStatus, 'publicKey'>, choices?: PushChoices) {
  const key = chooseKey(import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined, status.publicKey);
  if (permission() === 'denied') throw new PushError('denied');
  if (permission() !== 'granted') {
    const answer = await Notification.requestPermission();
    if (answer !== 'granted') throw new PushError(answer === 'denied' ? 'denied' : 'dismissed');
  }
  const worker = await registration();
  let subscription = await worker.pushManager.getSubscription();
  // Made with another key (the keys were changed): the server's messages would be refused, so start again.
  if (subscription && keyText(subscription.options.applicationServerKey) !== key) {
    await subscription.unsubscribe().catch(() => false);
    subscription = null;
  }
  subscription ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  const result = await pushApi(account).subscribe(subscription.toJSON(), choices);
  remember(account, subscription.endpoint);
  return { ...result, endpoint: subscription.endpoint };
}

/** Turns push off for `account` in this browser; the browser's subscription goes when no account uses it. */
export async function disablePush(account: Account) {
  const subscription = await currentSubscription();
  if (subscription) await pushApi(account).unsubscribe(subscription.endpoint);
  const left = forget(account);
  if (subscription && !left.length) await subscription.unsubscribe().catch(() => false);
}

/**
 * Signing out: this browser stops receiving the account's notices, so the next person here doesn't see them. Quick
 * and quiet: sign-out never waits more than a moment for it, and a failure only leaves a subscription the server
 * removes on its own later.
 */
export async function forgetDevice(account: Account) {
  if (!pushMemory().accounts.includes(account)) return;
  const subscription = await currentSubscription();
  if (subscription) await Promise.race([pushApi(account).unsubscribe(subscription.endpoint).catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 1500))]);
  const left = forget(account);
  if (subscription && !left.length) await subscription.unsubscribe().catch(() => false);
}

const DAY_MS = 86_400_000;
/**
 * At app start, when push was turned on here before: keeps the server in step with the browser. Costs nothing unless
 * something changed or a day has passed: permission withdrawn (the server forgets this device), the browser renewed
 * its subscription (the new address is sent), or a daily check that each account still has it (it keeps the server
 * record from expiring). An account that is signed out is simply dropped from the list; when the server can't be
 * reached, everything stays as it was and is tried again at the next start.
 */
export async function resyncPush(now = Date.now()) {
  const memory = pushMemory();
  if (!memory.accounts.length) return;
  const subscription = await currentSubscription();
  if (permission() !== 'granted') {
    await Promise.all(memory.accounts.map((account) => memory.endpoint && pushApi(account).unsubscribe(memory.endpoint).catch(() => undefined)));
    savePushMemory({ ...memory, accounts: [] });
    return;
  }
  const renewed = !subscription || subscription.endpoint !== memory.endpoint;
  if (!renewed && now - memory.checkedAt < DAY_MS) return;
  const kept: Account[] = [];
  let unfinished = false;
  for (const account of memory.accounts) {
    try {
      if (!subscription) {
        const status = await pushApi(account).status(null);
        if (status.available) { await enablePush(account, status); kept.push(account); }
      } else if (renewed) {
        if (memory.endpoint) await pushApi(account).unsubscribe(memory.endpoint).catch(() => undefined);
        await pushApi(account).subscribe(subscription.toJSON());
        kept.push(account);
      } else if ((await pushApi(account).status(subscription.endpoint)).subscribed) kept.push(account);
    } catch (failure) {
      // Signed out of that account here: it no longer counts on this browser. Anything else: try again next time.
      if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) continue;
      unfinished = true;
      kept.push(account);
    }
  }
  const latest = await currentSubscription();
  savePushMemory(unfinished ? { ...memory, accounts: kept } : { accounts: kept, endpoint: latest?.endpoint ?? '', checkedAt: now });
}
