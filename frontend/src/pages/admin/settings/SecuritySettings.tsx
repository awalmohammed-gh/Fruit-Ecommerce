/**
 * SecuritySettings: Settings → Security: the operator's own password, second sign-in step and Sign out everywhere. Module: pages/admin/settings.
 * Someone with a temporary password is brought here first (routes/AdminRoute.tsx) and doesn't see the second step yet; the
 * server refuses everything else until it is changed. Where the second step is required, they are kept here until it is on too.
 */
import { useState, type FormEvent } from "react";
import { EyeIcon, EyeOffIcon, LoaderCircleIcon, LockKeyholeIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import { Notice } from "../../../components/admin/States";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import SignOutEverywhere from "./SignOutEverywhere";
import TwoStepSettings from "./TwoStepSettings";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

function PasswordForm() {
  const { admin, changePassword } = useAdminAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Which password fields are showing what was typed (the eye buttons).
  const [shown, setShown] = useState<Record<string, boolean>>({});

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (next !== confirm) return setError("New passwords do not match");
    setSaving(true);
    setError("");
    try {
      const message = await changePassword(current, next, confirm);
      setCurrent(""); setNext(""); setConfirm("");
      toast.success(message);
    } catch (failure) {
      const message = errorMessage(failure, "Unable to change password");
      setError(message); toast.error(message);
    } finally { setSaving(false); }
  };

  return <Panel icon={LockKeyholeIcon} title="Password" description="Change your password. Other admin sessions will be signed out.">
    <form onSubmit={submit} className={s.fields}>
      {admin?.mustChangePassword && <Notice tone="info">Change your temporary password to open your assigned workspace.</Notice>}
      <fieldset disabled={saving} className={s.personalFields}>
        {[{ id: "current", label: "Current password", value: current, change: setCurrent, autoComplete: "current-password" },
          { id: "new", label: "New password", value: next, change: setNext, autoComplete: "new-password" },
          { id: "confirm", label: "Confirm new password", value: confirm, change: setConfirm, autoComplete: "new-password" }].map((field) => <div key={field.id} className={ui.field}>
          <label htmlFor={`admin-password-${field.id}`} className={ui.label}>{field.label}</label>
          <div style={{ position: "relative" }}>
            <input id={`admin-password-${field.id}`} type={shown[field.id] ? "text" : "password"} required minLength={field.id === "current" ? undefined : 8} autoComplete={field.autoComplete} value={field.value} onChange={(event) => field.change(event.target.value)} className={ui.input} style={{ paddingRight: 44 }} />
            <button type="button" className={ui.iconButton} style={{ position: "absolute", right: 3, top: "50%", transform: "translateY(-50%)" }}
              onClick={() => setShown((value) => ({ ...value, [field.id]: !value[field.id] }))} aria-label={`${shown[field.id] ? "Hide" : "Show"} ${field.label.toLowerCase()}`} aria-pressed={!!shown[field.id]}>
              {shown[field.id] ? <EyeOffIcon aria-hidden="true" /> : <EyeIcon aria-hidden="true" />}
            </button>
          </div>
        </div>)}
      </fieldset>
      <p className={ui.hint}>Use at least 8 characters. Your current session stays signed in.</p>
      {error && <Notice tone="error">{error}</Notice>}
      <div className={s.personalActions}><button type="submit" className={`${ui.button} ${ui.primary}`} disabled={saving || !current || !next || !confirm}>
        {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <LockKeyholeIcon aria-hidden="true" />} {saving ? "Changing password…" : "Change password"}
      </button></div>
    </form>
  </Panel>;
}

export default function SecuritySettings() {
  const { admin } = useAdminAuth();
  return <div className={s.stack}>
    <PasswordForm />
    {!admin?.mustChangePassword && <TwoStepSettings />}
    <SignOutEverywhere />
  </div>;
}
