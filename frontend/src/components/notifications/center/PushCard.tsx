/**
 * PushCard: push notifications on this device, beside the Notification Center's inbox. Module:
 * components/notifications/center. Shows whether this device gets push (Enabled, Off, Blocked or not possible here),
 * a button to turn it on, and a switch for each kind of notice, each saved as it changes. The full settings, with help
 * for blocked browsers, iPhones and a test message, are on the Notification Settings tab (PushSettings); both use
 * usePushDevice, so they always agree.
 *
 * Props: account (whose devices), group (which kinds: "business" for a seller team, "admin" for management),
 * icons (an icon per kind key), onOpenSettings (switches to the Notification Settings tab).
 */
import { BellRingIcon, CheckIcon, LaptopIcon, ShieldAlertIcon, type LucideIcon } from "lucide-react";
import type { PushChoice } from "../../../frontApisRoute/push";
import type { Account } from "../../../frontApisRoute/session";
import { PUSH_LIMITS, usePushDevice } from "../usePushDevice";
import { DevicesArt } from "./art";
import s from "./center.module.css";

export default function PushCard({ account, group, icons, onOpenSettings }: {
  account: Account; group: PushChoice["group"]; icons: Record<string, LucideIcon>; onOpenSettings: () => void;
}) {
  const push = usePushDevice(account);
  const { status } = push;
  const choices = status?.categories.filter((choice) => choice.group === group) ?? [];
  const on = !!status?.subscribed;
  const working = push.busy !== null;
  const reason = push.support !== "supported" ? `${PUSH_LIMITS[push.support].title}.`
    : push.loadError || (status && !status.available ? "Push notifications aren't switched on for GreenFarm yet." : "");

  return (
    <section className={`${s.card} ${s.push}`} aria-labelledby="nc-push">
      <div className={s.pushHero}>
        <div>
          <h2 id="nc-push">Push Notifications</h2>
          <p>Get real-time alerts on this device, even when GreenFarm isn't open.</p>
        </div>
        <DevicesArt />
      </div>

      <div className={s.device}>
        <LaptopIcon aria-hidden="true" />
        <div>
          <strong>This device</strong>
          <span>{status?.device ?? (on ? "Connected" : "This browser")}</span>
        </div>
        {reason ? <span className={`${s.pill} ${s.pillOff}`}>Not available</span>
          : !status ? <span className={`${s.pill} ${s.pillOff}`} role="status">Checking…</span>
          : on ? <span className={`${s.pill} ${s.pillOn}`}><CheckIcon aria-hidden="true" />Enabled</span>
          : push.allowed === "denied" ? <span className={`${s.pill} ${s.pillBlocked}`}><ShieldAlertIcon aria-hidden="true" />Blocked</span>
          : <button type="button" className={`${s.rowAction} ${s.turnOn}`} disabled={working} onClick={() => void push.turnOn()}>
            <BellRingIcon aria-hidden="true" />{push.busy === "on" ? "Turning on…" : "Turn on"}
          </button>}
      </div>

      {choices.length > 0 && (
        <fieldset className={s.types} style={{ border: 0, margin: 0 }}>
          <h3>Notification types</h3>
          {choices.map((choice) => {
            const Icon = icons[choice.key] ?? BellRingIcon;
            const id = `nc-push-${choice.key}`;
            return (
              <div key={choice.key} className={s.type}>
                <span className={s.typeIcon}><Icon aria-hidden="true" /></span>
                <div>
                  <label htmlFor={id}>{choice.label}</label>
                  <p id={`${id}-hint`}>{choice.description}</p>
                </div>
                <span className={s.switch}>
                  <input id={id} type="checkbox" checked={on && choice.on} disabled={!on || working} aria-describedby={`${id}-hint`}
                    onChange={(event) => void push.choose(choice, event.target.checked)} />
                  <span aria-hidden="true" />
                </span>
              </div>
            );
          })}
        </fieldset>
      )}

      {push.message ? <p className={s.pushNote} role={push.message.tone === "error" ? "alert" : "status"}>{push.message.text}</p>
        : <p className={s.pushNote}>
          {reason || (!on && status ? "Turn push on to choose which notices this device shows." : "Your bell keeps every notice either way.")}{" "}
          <button type="button" className={s.linkButton} onClick={onOpenSettings}>{reason || push.allowed === "denied" ? "How to fix this" : "More settings"}</button>
        </p>}
    </section>
  );
}
