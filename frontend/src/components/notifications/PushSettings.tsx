/**
 * PushSettings: push notifications on this device for one signed-in account. Module: components/notifications; shown
 * in My Account → Notifications (customer, "shopping" choices), the seller's Notifications page ("business"), the
 * rider's Profile ("delivery") and the admin's Notifications Settings ("admin"). Loaded lazily by those pages only.
 *
 * What it shows, in order of what applies: why this device can't receive push (with directions, such as adding the app
 * to the Home Screen on iPhone), that push isn't available yet, that the browser blocks it (with how to allow it), or
 * the switch for this device, a test message, and the kinds of notice for this place, each one saved as it is changed.
 * Everything is visible: no drop-downs. The in-app bell keeps every notice whatever is chosen here.
 *
 * Props: account (whose devices), group (which choices to show). State: the server's answer for this browser, the
 * browser's permission, what is being saved, and the last message. Asks for permission only when the button is pressed.
 */
import { useCallback, useEffect, useState } from 'react';
import { BellOffIcon, BellRingIcon, SendIcon, ShieldCheckIcon, SmartphoneIcon } from 'lucide-react';
import s from '../settings/settings.module.css';
import { ApiError } from '../../frontApisRoute/client';
import { pushApi, type PushChoice, type PushStatus } from '../../frontApisRoute/push';
import type { Account } from '../../frontApisRoute/session';
import { browserEnvironment, currentSubscription, disablePush, enablePush, permission, pushSupport, PushError, type PushSupport } from '../../pwa/push';
import { askLater, TURNED_OFF_DAYS } from '../../pwa/pushQuestion';

type Group = PushChoice['group'];
type Message = { tone: 'ok' | 'error'; text: string };

/** Devices that can't receive push here, and what the person can do about it. */
const LIMITS: Record<Exclude<PushSupport, 'supported'>, { title: string; text: string; steps?: string[] }> = {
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

const BLOCKED_STEPS = [
  'Chrome or Edge on a computer: click the icon to the left of the address, open Site settings (or Permissions), set Notifications to Allow, then reload this page.',
  'Firefox: click the icon to the left of the address and clear the blocked notifications permission, then reload.',
  'Safari on a Mac: Safari → Settings → Websites → Notifications, and set GreenFarm to Allow.',
  'Android: in the browser, open ⋮ → Settings → Site settings → Notifications and allow GreenFarm; also check Android Settings → Apps → your browser → Notifications.',
  'iPhone or iPad (Home Screen app): Settings → Notifications → GreenFarm → Allow Notifications.',
];

/** This device's subscription (if any) and what the server knows about it. */
async function readStatus(account: Account) {
  const subscription = await currentSubscription();
  return { endpoint: subscription?.endpoint ?? null, status: await pushApi(account).status(subscription?.endpoint ?? null) };
}

function explain(failure: unknown) {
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

export default function PushSettings({ account, group }: { account: Account; group: Group }) {
  const [support] = useState(() => pushSupport(browserEnvironment()));
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [allowed, setAllowed] = useState(permission);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [loadError, setLoadError] = useState('');

  const show = useCallback((answer: Awaited<ReturnType<typeof readStatus>>) => { setEndpoint(answer.endpoint); setStatus(answer.status); setLoadError(''); }, []);
  const load = () => readStatus(account).then(show, (failure) => setLoadError(explain(failure)));
  useEffect(() => {
    if (support !== 'supported') return;
    let open = true; // a page left before the answer arrives is not updated
    readStatus(account).then((answer) => { if (open) show(answer); }, (failure) => { if (open) setLoadError(explain(failure)); });
    return () => { open = false; };
  }, [account, show, support]);

  const act = async (name: string, work: () => Promise<void>) => {
    setBusy(name); setMessage(null);
    try { await work(); } catch (failure) { setMessage({ tone: 'error', text: explain(failure) }); }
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

  const limit = support === 'supported' ? null : LIMITS[support];
  const choices = status?.categories.filter((choice) => choice.group === group) ?? [];
  const working = busy !== null;

  return <section aria-labelledby={`push-${group}`} className="mt-8 border-t border-app-border pt-6 first:mt-0 first:border-t-0 first:pt-0">
    <h2 id={`push-${group}`} className="flex items-center gap-2 text-ui-section font-semibold text-app-green"><BellRingIcon size={18} aria-hidden="true" />Push notifications on this device</h2>
    <p className={s.muted}>Get GreenFarm notices on this {group === 'delivery' ? 'phone' : 'device'} even when GreenFarm isn't open. Each device is set up on its own, and your notification bell keeps every notice either way.</p>

    {limit ? <div className="mt-4 rounded-xl border border-app-border bg-app-cream/40 p-4" role="note">
      <p className="flex items-start gap-2 font-semibold text-app-green"><SmartphoneIcon size={17} aria-hidden="true" className="mt-0.5 shrink-0" />{limit.title}</p>
      <p className={`${s.muted} mt-1`}>{limit.text}</p>
      {limit.steps && <ol className="mt-2 list-decimal space-y-1 pl-6 text-app-text">{limit.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
    </div>
    : loadError ? <div className="mt-4" role="alert"><p className={s.muted}>{loadError}</p><button type="button" className={`${s.button} mt-2`} onClick={() => void load()}>Try again</button></div>
    : !status ? <p className={`${s.muted} mt-4`} role="status">Checking this device…</p>
    : !status.available ? <p className={`${s.muted} mt-4`}>Push notifications aren't available yet. Your notification bell still shows every notice.</p>
    : <>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="mr-auto font-medium text-app-text" role="status">{status.subscribed ? `On for this device${status.device ? ` (${status.device})` : ''}.` : allowed === 'denied' ? 'Blocked in this browser.' : 'Off for this device.'}</p>
        {status.subscribed ? <>
          <button type="button" className={s.button} disabled={working} onClick={() => void test()}><SendIcon size={15} aria-hidden="true" />{busy === 'test' ? 'Sending…' : 'Send a test notification'}</button>
          <button type="button" className={s.button} disabled={working} onClick={() => void turnOff()}><BellOffIcon size={15} aria-hidden="true" />{busy === 'off' ? 'Turning off…' : 'Turn off on this device'}</button>
        </> : allowed !== 'denied' && <button type="button" className={`${s.button} ${s.primary}`} disabled={working} onClick={() => void turnOn()}><BellRingIcon size={15} aria-hidden="true" />{busy === 'on' ? 'Turning on…' : 'Turn on notifications'}</button>}
      </div>

      {allowed === 'denied' && !status.subscribed && <div className="mt-4 rounded-xl border border-app-border p-4">
        <p className="font-semibold text-app-green">GreenFarm's notifications are blocked in this browser. To allow them:</p>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-app-text">{BLOCKED_STEPS.map((step) => <li key={step}>{step}</li>)}</ul>
        <p className={`${s.muted} mt-2`}>Then come back here and press Turn on notifications.</p>
      </div>}

      {status.subscribed && choices.length > 0 && <fieldset className="mt-5">
        <legend className="mb-2 font-semibold text-app-green">Send these to this device</legend>
        {choices.map((choice) => <div key={choice.key} className={s.choice}>
          <div><label htmlFor={`push-${group}-${choice.key}`}><strong>{choice.label}</strong></label><p id={`push-${group}-${choice.key}-hint`} className={s.muted}>{choice.description}</p></div>
          <span className={s.switch}><input id={`push-${group}-${choice.key}`} type="checkbox" checked={choice.on} disabled={working} aria-describedby={`push-${group}-${choice.key}-hint`}
            onChange={(event) => void choose(choice, event.target.checked)} /><span aria-hidden="true" /></span>
        </div>)}
      </fieldset>}
    </>}

    {message && <p className={`mt-3 ${message.tone === 'error' ? 'text-red-700' : 'text-app-green'}`} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
    <p className={s.note}><ShieldCheckIcon size={17} aria-hidden="true" /><span>Messages on the lock screen are short: never payment references, amounts, codes or passwords. The full notice is in your bell after you sign in. Signing out on this device turns its notifications off.</span></p>
  </section>;
}
