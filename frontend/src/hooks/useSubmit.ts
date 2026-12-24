/**
 * useSubmit: saving something from a form or dialog. Module: hooks. Used by the finance pages and the seller's earnings.
 * submit runs one request at a time, shows the server's message as a toast (an empty one shows nothing) and then calls `done`; a failure stays in
 * `error` for the form to show, so nothing typed is lost.
 */
import { useState } from "react";
import toast, { errorMessage } from "../components/toast/toast";

export function useSubmit(fallback: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async <T extends { message: string }>(save: () => Promise<T>, done: (result: T) => void) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await save();
      if (result.message) toast.success(result.message);
      done(result);
    } catch (failure) {
      setError(errorMessage(failure, fallback));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}
