/**
 * ChangePassword: a delivery partner's own password, on their profile page. Module: components/Delivery.
 * API: deliveryApi.changePassword, which signs out their other devices and gives this one a fresh sign-in.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { passwordErrors } from "../../utils/customerSettings";
import toast, { errorMessage } from "../toast/toast";
import PasswordInput from "./PasswordInput";

const EMPTY = { current: "", next: "", confirm: "" };
const FIELDS = [["current", "Current password", "current-password"], ["next", "New password", "new-password"], ["confirm", "New password again", "new-password"]] as const;

export default function ChangePassword() {
  const [typed, setTyped] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const problem = Object.values(passwordErrors(typed.current, typed.next, typed.confirm)).find(Boolean);
    if (problem) return setError(problem);
    setSaving(true);
    setError("");
    try {
      toast.success((await deliveryApi.changePassword(typed.current, typed.next)).message);
      setTyped(EMPTY);
    } catch (failure) {
      setError(errorMessage(failure, "Unable to change your password"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate className="bg-white rounded-2xl border border-app-border/60 shadow-sm p-5 sm:p-6 space-y-5 xl:col-start-2">
      <div>
        <h2 className="text-ui-section text-app-green">Password</h2>
        <p className="mt-1 text-ui-body text-app-text-light">At least 8 characters. Your other phones and computers will be signed out.</p>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-ui-body text-red-700">{error}</p>}
      <div className="grid sm:grid-cols-2 gap-4">
        {FIELDS.map(([name, label, autoComplete]) => (
          <PasswordInput key={name} id={`partner-password-${name}`} label={label} autoComplete={autoComplete} maxLength={72} disabled={saving}
            className={name === "current" ? "sm:col-span-2" : ""} value={typed[name]} onChange={(event) => setTyped({ ...typed, [name]: event.target.value })} />
        ))}
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={saving || Object.values(typed).some((value) => !value)} className="w-full sm:w-auto h-12 px-8 bg-app-green text-white font-semibold rounded-xl hover:bg-app-green-light disabled:opacity-60 flex-center gap-2">
          {saving && <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />} Change password
        </button>
      </div>
    </form>
  );
}
