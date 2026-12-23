/**
 * ResetPassword (/reset-password, and /delivery-partner/reset-password with account="partner"): step two of a forgotten
 * password, choosing a new one from the emailed link (feature: authentication). Module: pages.
 * The token is in the link's #fragment, so it never reaches a server log; it is read once and removed from the address.
 * The link is checked before the form shows. Saving ends every sign-in the account had, in this tab and the others.
 * API: validateResetToken and resetPassword of that account (utils/resetAccounts.ts).
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangleIcon, CheckCircle2Icon, CheckIcon, CircleIcon, EyeIcon, EyeOffIcon, Loader2Icon, Lock, RefreshCwIcon } from "lucide-react";
import AuthPageShell from "../components/auth/AuthPageShell";
import { ApiError } from "../frontApisRoute/client";
import { announceSessionChange, endLocalSession } from "../frontApisRoute/session";
import { errorMessage } from "../components/toast/toast";
import { RESET_ACCOUNTS, type ResetAccount } from "../utils/resetAccounts";

type LinkProblem = "invalid" | "expired" | "used" | "replaced";
const PROBLEM_TITLES: Record<LinkProblem, string> = {
  invalid: "This link isn't valid",
  expired: "This link has expired",
  used: "This link has already been used",
  replaced: "A newer link has been sent",
};
const isProblem = (value: unknown): value is LinkProblem => typeof value === "string" && value in PROBLEM_TITLES;

type Status =
  | { step: "checking" }
  | { step: "ready" }
  | { step: "problem"; problem: LinkProblem; message: string }
  | { step: "offline"; message: string }
  | { step: "done"; message: string };

/**
 * The token is in the link's #fragment (…/reset-password#token=…). Browsers never send a fragment to a server, so it
 * stays out of request logs, analytics and Referer headers. It is read once and removed from the address bar.
 */
function tokenFromAddress() {
  return new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
}
const byteLength = (value: string) => new TextEncoder().encode(value).length;
const REDIRECT_SECONDS = 5;

// Step two of a forgotten password: the link from the email opens this page to choose a new password.
export default function ResetPassword({ account = "customer" }: { account?: ResetAccount }) {
  const { api, signIn, forgot, use } = RESET_ACCOUNTS[account];
  const navigate = useNavigate();
  const [token] = useState(tokenFromAddress);
  const [status, setStatus] = useState<Status>(() => token
    ? { step: "checking" }
    : { step: "problem", problem: "invalid", message: "This page needs the link from your password reset email. Please request a new link if you need one." });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [attempt, setAttempt] = useState(0);

  // The token leaves the address bar (and the browser history) as soon as the page has it.
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);

  // Is the link still usable? Checked before the form is shown.
  useEffect(() => {
    if (!token) return;
    let current = true;
    api.validateResetToken(token).then(
      () => { if (current) setStatus({ step: "ready" }); },
      (failure: unknown) => {
        if (!current) return;
        if (failure instanceof ApiError && isProblem(failure.reason)) setStatus({ step: "problem", problem: failure.reason, message: failure.message });
        else setStatus({ step: "offline", message: errorMessage(failure, "We couldn't check your link. Please try again.") });
      },
    );
    return () => { current = false; };
  }, [api, token, attempt]);

  // After a successful reset, on to the sign-in page.
  useEffect(() => {
    if (status.step !== "done") return;
    const timer = window.setTimeout(() => navigate(signIn, { replace: true, state: { passwordReset: true } }), REDIRECT_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [status.step, navigate, signIn]);

  const rules = [
    { label: "At least 8 characters", met: password.length >= 8 },
    { label: "No longer than 72 characters", met: password.length > 0 && byteLength(password) <= 72 },
    { label: "Both passwords match", met: confirm.length > 0 && password === confirm },
  ];
  const valid = rules.every((rule) => rule.met);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    if (!valid) { setError(password !== confirm ? "The passwords don't match." : "Your new password doesn't meet the requirements yet."); return; }
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const { message } = await api.resetPassword(token, password);
      // Every sign-in this account had has ended, this browser's too: forget it here and in other open tabs.
      endLocalSession(account);
      announceSessionChange(account);
      setPassword(""); setConfirm("");
      setStatus({ step: "done", message });
    } catch (failure) {
      if (failure instanceof ApiError && isProblem(failure.reason)) setStatus({ step: "problem", problem: failure.reason, message: failure.message });
      else setError(errorMessage(failure, "We couldn't reset your password. Please try again."));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  const field = (id: string, label: string, value: string, onChange: (value: string) => void, shown: boolean, toggle: () => void, autoFocus = false) => (
    <div className="space-y-1">
      <label htmlFor={id} className="text-ui-label font-semibold text-gray-700 ml-1">{label}</label>
      <div className="relative group">
        <Lock className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-app-text-light group-focus-within:text-green-600 transition-colors duration-300" aria-hidden="true" />
        <input
          id={id}
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          maxLength={72}
          value={value}
          onChange={(event) => { onChange(event.target.value); setError(""); }}
          required
          autoFocus={autoFocus}
          disabled={saving}
          aria-describedby="reset-rules"
          className="w-full pl-12 pr-12 py-3 text-ui-field bg-white rounded-xl border border-app-border focus:border-green-500 focus:ring-2 focus:ring-green-500/20 outline-none transition-all duration-300 disabled:opacity-60"
        />
        <button type="button" onClick={toggle} disabled={saving} aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} aria-pressed={shown}
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-app-text-light hover:text-green-700 focus-visible:outline-2 focus-visible:outline-green-600">
          {shown ? <EyeOffIcon className="size-5" aria-hidden="true" /> : <EyeIcon className="size-5" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );

  return (
    <AuthPageShell
      panelTitle={<>Choose a new <span className="text-green-700">password</span></>}
      panelText="Pick something you haven't used here before, and keep it to yourself."
    >
      {status.step === "checking" && (
        <p role="status" className="flex items-center justify-center gap-3 py-16 text-ui-body text-app-text-light">
          <Loader2Icon className="size-5 animate-spin" aria-hidden="true" />Checking your reset link...
        </p>
      )}

      {status.step === "offline" && (
        <div className="text-center">
          <h1 className="text-gray-800 mb-3">We couldn't check your link</h1>
          <p role="alert" className="text-ui-body text-app-text-light">{status.message}</p>
          <button type="button" onClick={() => { setStatus({ step: "checking" }); setAttempt((value) => value + 1); }}
            className="mt-8 inline-flex items-center justify-center gap-2 w-full py-3.5 bg-green-950 text-white font-semibold rounded-xl hover:bg-green-900">
            <RefreshCwIcon className="size-5" aria-hidden="true" />Try again
          </button>
        </div>
      )}

      {status.step === "problem" && (
        <div className="text-center">
          <span className="mx-auto mb-6 flex size-14 items-center justify-center rounded-full bg-orange-100 text-orange-700">
            <AlertTriangleIcon className="size-7" aria-hidden="true" />
          </span>
          <h1 className="text-gray-800 mb-3">{PROBLEM_TITLES[status.problem]}</h1>
          <p role="alert" className="text-ui-body text-app-text-light leading-relaxed">{status.message}</p>
          <div className="mt-8 flex flex-col gap-3">
            <Link to={forgot} className="flex items-center justify-center gap-2 w-full py-3.5 bg-green-950 text-white font-semibold rounded-xl hover:bg-green-900 transition-colors duration-300">
              Request a new link
            </Link>
            <Link to={signIn} className="text-ui-button text-app-text-light hover:text-green-600 hover:underline">Back to sign in</Link>
          </div>
        </div>
      )}

      {status.step === "done" && (
        <div className="text-center">
          <span className="mx-auto mb-6 flex size-14 items-center justify-center rounded-full bg-green-100 text-green-700">
            <CheckCircle2Icon className="size-7" aria-hidden="true" />
          </span>
          <h1 className="text-gray-800 mb-3">Password reset</h1>
          <p role="status" className="text-ui-body text-gray-700 leading-relaxed">{status.message}</p>
          <p className="mt-3 text-ui-body text-app-text-light">For your security, you've been signed out on every device. Taking you to sign in...</p>
          <Link to={signIn} replace state={{ passwordReset: true }}
            className="mt-8 flex items-center justify-center gap-2 w-full py-3.5 bg-green-950 text-white font-semibold rounded-xl hover:bg-green-900 transition-colors duration-300">
            Sign in now
          </Link>
        </div>
      )}

      {status.step === "ready" && (
        <>
          <div className="text-center mb-10">
            <h1 className="text-gray-800 mb-3">Choose a new password</h1>
            <p className="text-ui-body text-app-text-light">You'll use it to {use} from now on.</p>
          </div>
          <form onSubmit={submit} noValidate className="space-y-6" aria-busy={saving}>
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-ui-body text-red-700">{error}</p>}
            {field("reset-password", "New Password", password, setPassword, showPassword, () => setShowPassword((value) => !value), true)}
            {field("reset-confirm", "Confirm Password", confirm, setConfirm, showConfirm, () => setShowConfirm((value) => !value))}
            <ul id="reset-rules" aria-label="Password requirements" className="space-y-1.5 rounded-xl bg-white/70 border border-app-border px-4 py-3">
              {rules.map((rule) => (
                <li key={rule.label} className={`flex items-center gap-2 text-ui-body ${rule.met ? "text-green-700" : "text-app-text-light"}`}>
                  {rule.met ? <CheckIcon className="size-4 shrink-0" aria-hidden="true" /> : <CircleIcon className="size-4 shrink-0" aria-hidden="true" />}
                  <span>{rule.label}<span className="sr-only">{rule.met ? ": done" : ": not yet"}</span></span>
                </li>
              ))}
            </ul>
            <button
              type="submit"
              disabled={saving || !valid}
              className="flex items-center justify-center gap-2 w-full py-3.5 bg-green-950 text-white font-semibold rounded-xl hover:bg-green-900 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
            >
              {saving ? <><Loader2Icon className="animate-spin size-5" aria-hidden="true" />Saving...</> : "Reset Password"}
            </button>
          </form>
          <div className="mt-8 text-center">
            <Link to={signIn} className="text-ui-button text-app-text-light hover:text-green-600 transition-colors duration-300">Back to sign in</Link>
          </div>
        </>
      )}
    </AuthPageShell>
  );
}
