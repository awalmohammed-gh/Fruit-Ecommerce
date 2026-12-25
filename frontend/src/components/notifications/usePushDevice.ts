/**
 * usePushDevice(account): push notifications on this device for one signed-in account, as state and actions.
 * Module: components/notifications. Used by PushSettings (the full settings, with help for blocked or unsupported
 * browsers) and PushCard (the short card beside the Notification Center's inbox), so both work the same way.
 *
 * Returns: support (whether this browser can receive push at all), status (the server's answer for this browser:
 * available, subscribed, device, the kinds of notice), allowed (the browser's permission), busy (the action running),
 * message (the last result), loadError, and the actions turnOn, turnOff, test, choose and load.
 * Asks the browser for permission only when turnOn is called.
 */
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../frontApisRoute/client';
import { pushApi, type PushChoice, type PushStatus } from '../../frontApisRoute/push';
import type { Account } from '../../frontApisRoute/session';
import { browserEnvironment, currentSubscription, disablePush, enablePush, permission, pushSupport, PushError, type PushSupport } from '../../pwa/push';
import { askLater, TURNED_OFF_DAYS } from '../../pwa/pushQuestion';

export type PushMessage = { tone: 'ok' | 'error'; text: string };

/** Devices that can't receive push here, and what the person can do about it. */
export const PUSH_LIMITS: Record<Exclude<PushSupport, 'supported'>, { title: string; text: string; steps?: string[] }> = {
  'ios-home-screen': {
    title: 'On iPhone and iPad, notifications come through the GreenFarm app on your Home Screen',
    text: 'Safari can only show notifications for sites added to the Home Screen. It takes a moment:',
    steps: ['Tap the Share button at the bottom of Safari.', 'Choose Add to Home Screen, then Add.', 'Open GreenFarm from your Home Screen, sign in, and come back to this page to turn notifications on.'],
  },
  'ios-update': { title: 'This iPhone or iPad needs an update first', text: 'Notifications from web apps need iOS or iPadOS 16.4 or later. Update in Settings → General → Software Update, or keep using the notification bell.' },
  'not-live': { title: 'Available on the live site', text: 'Push notifications work on the published GreenFarm site, not in this preview. The notification bell works here as usual.' },
  insecure: { title: 'Needs a secure connection', text: 'Push notifications only work when GreenFarm is opened over https://.' },
  unsupported: { title: "This browser can't receive push notifications", text: 'Try a current version of Chrome, Edge, Firefox or Safari, or keep using the notification bell, which always has every notice.' },
};

/** This device's subscription (if any) and what the server knows about it. */
async function readStatus(account: Account) {
  const subscription = await currentSubscription();
  return { endpoint: subscription?.endpoint ?? null, status: await pushApi(account).status(subscription?.endpoint ?? null) };
}

export function explainPush(failure: unknown) {
  if (failure instanceof PushError) return {
    denied: 'Notifications are blocked for GreenFarm in this browser. The steps below show how to allow them.',
    dismissed: 'Notifications were not allowed. Press Turn on notifications again and choose Allow.',
    'key-mismatch': "GreenFarm's notification keys don't match on this site, so messages can't be delivered. Please tell GreenFarm support.",
    unavailable: "Push notifications aren't available right now. Your notification bell still works.",
    'not-ready': 'The app is still getting ready on this device. Try again in a moment.',
  }[failure.code];
  if (failure instanceof ApiError) return failure.message;
  // PushManager itself failed: usually no connection to the browser's push service.
  return "This browser couldn't reach its push service. Check the connection and try again.";
}

export function usePushDevice(account: Account) {
  const [support] = useState(() => pushSupport(browserEnvironment()));
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [allowed, setAllowed] = useState(permission);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<PushMessage | null>(null);
  const [loadError, setLoadError] = useState('');

  const show = useCallback((answer: Awaited<ReturnType<typeof readStatus>>) => { setEndpoint(answer.endpoint); setStatus(answer.status); setLoadError(''); }, []);
  const load = () => readStatus(account).then(show, (failure) => setLoadError(explainPush(failure)));
  useEffect(() => {
    if (support !== 'supported') return;
    let open = true; // a page left before the answer arrives is not updated
    readStatus(account).then((answer) => { if (open) show(answer); }, (failure) => { if (open) setLoadError(explainPush(failure)); });
    return () => { open = false; };
  }, [account, show, support]);

  const act = async (name: string, work: () => Promise<void>) => {
    setBusy(name); setMessage(null);
    try { await work(); } catch (failure) { setMessage({ tone: 'error', text: explainPush(failure) }); }
    finally { setBusy(null); setAllowed(permission()); }
  };
  const turnOn = () => act('on', async () => {
    const result = await enablePush(account, status!);
    setEndpoint(result.endpoint);
    setStatus((previous) => previous && { ...previous, subscribed: true, device: result.device, categories: result.categories });
    setMessage({ tone: 'ok', text: `${result.message} Choose below which notices this device shows.` });
  });
  const turnOff = () => act('off', async () => {
    await disablePush(account);
    askLater(account, TURNED_OFF_DAYS); // turned off on purpose: AppNotices doesn't ask again
    setStatus((previous) => previous && { ...previous, subscribed: false, device: null });
    setMessage({ tone: 'ok', text: 'Notifications are off for this device. Your bell still shows every notice.' });
  });
  const test = () => act('test', async () => setMessage({ tone: 'ok', text: (await pushApi(account).test(endpoint!)).message }));
  const choose = (choice: PushChoice, on: boolean) => act(choice.key, async () => {
    const result = await pushApi(account).preferences(endpoint!, { [choice.key]: on });
    setStatus((previous) => previous && { ...previous, categories: result.categories });
    setMessage({ tone: 'ok', text: `${choice.label}: ${on ? 'on' : 'off'} for this device.` });
  });

  return { support, status, allowed, busy, message, loadError, turnOn, turnOff, test, choose, load };
}
