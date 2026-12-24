/**
 * ChangePassword: the rider's own password, opened by its button. Module: pages/delivery/profile; a row of
 * DeliveryProfile's "Sign-in and security" card.
 * API: deliveryApi.changePassword, which signs out their other devices and gives this one a fresh sign-in.
 */
import { useRef, useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import PasswordInput from "../../../components/Delivery/PasswordInput";
import toast, { errorMessage } from "../../../components/toast/toast";
import { deliveryApi } from "../../../frontApisRoute/delivery";
import { passwordErrors } from "../../../utils/customerSettings";
import styles from "../DeliveryProfile.module.css";

const EMPTY = { current: "", next: "", confirm: "" };
const FIELDS = [["current", "Current password", "current-password"], ["next", "New password", "new-password"], ["confirm", "New password again", "new-password"]] as const;

export default function ChangePassword() {
  const openButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toggle = (next: boolean) => { setOpen(next); setTyped(EMPTY); setError(""); };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const problem = Object.values(passwordErrors(typed.current, typed.next, typed.confirm)).find(Boolean);
    if (problem) return setError(problem);
    setSaving(true);
    setError("");
    try {
      toast.success((await deliveryApi.changePassword(typed.current, typed.next)).message);
      toggle(false);
      openButton.current?.focus();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to change your password"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.row}>
      <div><h3>Password</h3><p>At least 8 characters. Changing it signs out your other phones and computers.</p></div>
      <button ref={openButton} type="button" className={styles.quietButton} disabled={saving} aria-expanded={open} onClick={() => toggle(!open)}>{open ? "Cancel" : "Change password"}</button>
      {open && (
        <form onSubmit={save} noValidate className={styles.form}>
          {FIELDS.map(([name, label, autoComplete]) => (
            <PasswordInput key={name} id={`partner-password-${name}`} label={label} autoComplete={autoComplete} maxLength={72} disabled={saving}
              className={name === "current" ? styles.wide : ""} value={typed[name]} onChange={(event) => setTyped({ ...typed, [name]: event.target.value })} />
          ))}
          {error && <p role="alert" className={styles.refused}>{error}</p>}
          <button type="submit" disabled={saving || Object.values(typed).some((value) => !value)} className={styles.save}>
            {saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}Save new password
          </button>
        </form>
      )}
    </div>
  );
}
