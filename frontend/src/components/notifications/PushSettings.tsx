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
import { BellOffIcon, BellRingIcon, SendIcon, ShieldCheckIcon, SmartphoneIcon } from 'lucide-react';
import s from '../settings/settings.module.css';
import type { PushChoice } from '../../frontApisRoute/push';
import type { Account } from '../../frontApisRoute/session';
import { PUSH_LIMITS as LIMITS, usePushDevice } from './usePushDevice';

type Group = PushChoice['group'];

const BLOCKED_STEPS = [
  'Chrome or Edge on a computer: click the icon to the left of the address, open Site settings (or Permissions), set Notifications to Allow, then reload this page.',
  'Firefox: click the icon to the left of the address and clear the blocked notifications permission, then reload.',
  'Safari on a Mac: Safari → Settings → Websites → Notifications, and set GreenFarm to Allow.',
  'Android: in the browser, open ⋮ → Settings → Site settings → Notifications and allow GreenFarm; also check Android Settings → Apps → your browser → Notifications.',
  'iPhone or iPad (Home Screen app): Settings → Notifications → GreenFarm → Allow Notifications.',
];

export default function PushSettings({ account, group }: { account: Account; group: Group }) {
  const { support, status, allowed, busy, message, loadError, turnOn, turnOff, test, choose, load } = usePushDevice(account);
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
