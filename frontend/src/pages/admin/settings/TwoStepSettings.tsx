/**
 * TwoStepSettings: an administrator's own second sign-in step: a code from an app on their phone. Module: pages/admin/settings.
 * Shown under the password form in SecuritySettings. API: adminSettingsApi.twoStep, beginTwoStep, enableTwoStep, disableTwoStep.
 * Turning it on goes: password, add GreenFarm to the app, first code, backup codes. The key and the backup codes live only
 * in this component's state: nothing is stored in the browser, and leaving the page forgets them.
 * Where the step is required (the super admin, and money, seller or customer duties, on the live site), the dashboard waits
 * on this page until it is on (routes/AdminRoute.tsx). Turning it on or off goes through useAdminAuth, so the dashboard
 * opens or closes at once, without signing in again, while the backup codes stay on screen.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { CopyIcon, ExternalLinkIcon, LoaderCircleIcon, SmartphoneIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import Panel from "../../../components/admin/Panel";
import { Notice } from "../../../components/admin/States";
import toast, { errorMessage } from "../../../components/toast/toast";
import { adminSettingsApi } from "../../../frontApisRoute/adminSettings";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { useResource } from "../../../hooks/useResource";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

type Step = { name: "resting" | "password" | "off" } | { name: "app"; key: string; link: string } | { name: "backup"; codes: string[] };

const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Copying isn't allowed here. Write it down instead."));

export default function TwoStepSettings() {
  const { admin, enableTwoStep, disableTwoStep } = useAdminAuth();
  const status = useResource("admin-two-step", () => adminSettingsApi.twoStep());
  const [step, setStep] = useState<Step>({ name: "resting" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const go = (next: Step) => { setStep(next); setPassword(""); setCode(""); setError(""); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (step.name === "password") go({ name: "app", ...await adminSettingsApi.beginTwoStep(password) });
      else if (step.name === "app") { go({ name: "backup", codes: await enableTwoStep(code) }); status.reload(); }
      else { await disableTwoStep(password, code); go({ name: "resting" }); status.reload(); toast.success("The second step is off"); }
    } catch (failure) {
      setCode(""); setError(errorMessage(failure, "Unable to save this"));
    } finally { setBusy(false); }
  };

  const passwordField = <div className={ui.field}>
    <label htmlFor="two-step-password" className={ui.label}>Your password</label>
    <input id="two-step-password" type="password" required autoComplete="current-password" className={ui.input} value={password} onChange={(event) => setPassword(event.target.value)} />
  </div>;
  const codeField = (hint: string) => <div className={ui.field}>
    <label htmlFor="two-step-code" className={ui.label}>Code</label>
    <input id="two-step-code" required maxLength={20} autoComplete="one-time-code" spellCheck={false} className={ui.input} value={code} onChange={(event) => setCode(event.target.value)} />
    <p className={ui.hint}>{hint}</p>
  </div>;
  const form = (fields: ReactNode, button: string, danger = false) => <form onSubmit={submit} className={s.fields}>
    <fieldset disabled={busy} className={s.personalFields}>{fields}</fieldset>
    {error && <Notice tone="error">{error}</Notice>}
    <div className={s.personalActions}>
      <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => go({ name: "resting" })}>Cancel</button>
      <button type="submit" className={`${ui.button} ${danger ? ui.danger : ui.primary}`} disabled={busy}>{busy && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} {button}</button>
    </div>
  </form>;

  const body = () => {
    switch (step.name) {
      case "password": return form(passwordField, "Continue");
      case "app": return form(<>
        <ol className={s.twoStepList}>
          <li>Install a code app on your phone, for example Google Authenticator.</li>
          <li>On this phone? <a href={step.link} className={s.twoStepLink}>Open the code app <ExternalLinkIcon aria-hidden="true" /></a>. On a computer, choose "Enter a setup key" in the app, name it GreenFarm and type this key:</li>
        </ol>
        <div className={s.twoStepKey}><code>{step.key.match(/.{1,4}/g)!.join(" ")}</code>
          <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => void copy(step.key)}><CopyIcon aria-hidden="true" /> Copy</button></div>
        <Notice tone="warning">Don't send this key or a picture of it to anyone. Whoever has it can make your codes.</Notice>
        {codeField("Type the 6 digits the app shows for GreenFarm. Your other admin sessions will be signed out.")}
      </>, "Turn on");
      case "off": return form(<>
        {status.data?.required && <Notice tone="warning">Your account needs the second step. Until you turn it on again, for example with a new phone, only this page opens.</Notice>}
        {passwordField}{codeField("The 6 digits in your app, or a backup code.")}
      </>, "Turn off", true);
      case "backup": return <div className={s.fields}>
        <Notice tone="info">The second step is on. From now on you sign in with your password and a code.</Notice>
        <p>Write these backup codes on paper and keep them somewhere safe. If you lose your phone, each one signs you in once. <strong>They are not shown again.</strong></p>
        <ul className={s.twoStepCodes}>{step.codes.map((backup) => <li key={backup}><code>{backup}</code></li>)}</ul>
        <div className={s.personalActions}>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => void copy(step.codes.join("\n"))}><CopyIcon aria-hidden="true" /> Copy</button>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => go({ name: "resting" })}>I have written them down</button>
        </div>
      </div>;
      default: return <div className={s.fields}>
        {admin?.mustTurnOnSecondStep && <Notice tone="info">Turn on the second step to open your dashboard. GreenFarm asks for it on every account that can move money or decide about sellers and customers.</Notice>}
        {status.data ? <>
          <p>{status.data.on ? <Badge tone="success">On</Badge> : <Badge tone="neutral">Off</Badge>} {status.data.on
            ? `${status.data.backupCodesLeft} backup ${status.data.backupCodesLeft === 1 ? "code" : "codes"} left. To get new codes or use another phone, turn it off and on again.`
            : "Somebody who learns your password can sign in as you. With this on, they also need your phone."}</p>
          <div className={s.personalActions}><button type="button" className={`${ui.button} ${status.data.on ? ui.secondary : ui.primary}`} onClick={() => go({ name: status.data!.on ? "off" : "password" })}>{status.data.on ? "Turn off" : "Turn on"}</button></div>
        </> : status.error ? <Notice tone="error">{status.error}</Notice> : <p role="status">Loading…</p>}
      </div>;
    }
  };

  return <Panel icon={SmartphoneIcon} title="Second sign-in step" description="A code from an app on your phone, asked for after your password.">{body()}</Panel>;
}
