/**
 * PasswordPrompt: asks an administrator for their password before a money change. Module: components/admin.
 * Mounted once in pages/admin/AdminLayout.tsx. The server decides which actions need it (backend/middleware/
 * recentPassword.ts); the API client calls this when one does, then sends the same request again, so the page that asked
 * only sees its answer. The password is kept only while the box is open.
 */
import { useEffect, useRef, useState } from "react";
import { adminSettingsApi } from "../../frontApisRoute/adminSettings";
import { answerPasswordNeeded } from "../../frontApisRoute/client";
import { errorMessage } from "../toast/toast";
import FormDialog, { TextField } from "./FormDialog";

export default function PasswordPrompt() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Tells the waiting request whether the password was right (true) or the box was closed (false).
  const answer = useRef<(confirmed: boolean) => void>(undefined);
  const field = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stop = answerPasswordNeeded(() => new Promise((resolve) => { answer.current = resolve; setOpen(true); }));
    return () => { stop(); answer.current?.(false); };
  }, []);

  // Ready to type when the box opens (a dialog would start on its close button), and again after a wrong password.
  useEffect(() => { if (open && !busy) field.current?.querySelector("input")?.focus(); }, [open, busy]);

  const finish = (confirmed: boolean) => { setOpen(false); setPassword(""); setError(""); answer.current?.(confirmed); };
  const submit = async () => {
    setBusy(true); setError("");
    try {
      await adminSettingsApi.confirmPassword(password);
      finish(true);
    } catch (failure) {
      setPassword(""); setError(errorMessage(failure, "Unable to check your password"));
    } finally { setBusy(false); }
  };

  if (!open) return null;
  return <FormDialog title="Enter your password" description="This changes GreenFarm's money or who can reach it. You won't be asked again for 10 minutes."
    submitLabel="Continue" busy={busy} error={error} disabled={!password} onClose={() => finish(false)} onSubmit={submit}>
    <div ref={field}><TextField label="Your password" type="password" autoComplete="current-password" value={password} onChange={setPassword} disabled={busy} /></div>
  </FormDialog>;
}
