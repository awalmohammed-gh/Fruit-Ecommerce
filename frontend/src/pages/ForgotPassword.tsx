/**
 * ForgotPassword (/forgot-password, and /delivery-partner/forgot-password with account="partner"): step one of a
 * forgotten password, asking for a reset link by email (feature: authentication). Module: pages. API: forgotPassword of
 * that account (utils/resetAccounts.ts). The answer is the same whether or not
 * the address has an account, so the page can't be used to find out who shops here.
 */
import { useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeftIcon, Loader2Icon, MailCheckIcon, MailIcon } from "lucide-react";
import AuthPageShell from "../components/auth/AuthPageShell";
import { RESET_ACCOUNTS, type ResetAccount } from "../utils/resetAccounts";
import { errorMessage } from "../components/toast/toast";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Step one of a forgotten password: ask for a reset link by email. The answer is the same whether or not the
// address has an account, so the page can't be used to find out who shops here.
export default function ForgotPassword({ account = "customer" }: { account?: ResetAccount }) {
  const { api, signIn, who } = RESET_ACCOUNTS[account];
  const location = useLocation();
  // Back at sign-in, the shopper still returns to the page they started from.
  const signInState = { from: location.state?.from };
  const [email, setEmail] = useState<string>(typeof location.state?.email === "string" ? location.state.email : "");
  const [error, setError] = useState("");
  const [sentMessage, setSentMessage] = useState("");
  const [loading, setLoading] = useState(false);
  // A second click (or Enter) while the first request is on its way does nothing.
  const sending = useRef(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current) return;
    const address = email.trim();
    if (!EMAIL.test(address)) { setError("Please enter a valid email address."); return; }
    sending.current = true;
    setLoading(true);
    setError("");
    try {
      const { message } = await api.forgotPassword(address);
      setSentMessage(message);
    } catch (failure) {
      setError(errorMessage(failure, "We couldn't send the reset link. Please try again."));
    } finally {
      sending.current = false;
      setLoading(false);
    }
  };

  return (
    <AuthPageShell
      panelTitle={<>Forgot your <span className="text-green-700">password?</span></>}
      panelText="It happens. We'll email you a secure link to choose a new one."
    >
      {sentMessage ? (
        <div className="text-center">
          <span className="mx-auto mb-6 flex size-14 items-center justify-center rounded-full bg-green-100 text-green-700">
            <MailCheckIcon className="size-7" aria-hidden="true" />
          </span>
          <h1 className="text-gray-800 mb-3">Check your email</h1>
          <p role="status" className="text-ui-body text-gray-700 leading-relaxed">{sentMessage}</p>
          <p className="mt-4 text-ui-body text-app-text-light leading-relaxed">
            The link expires in 15 minutes. If it doesn't arrive in a few minutes, check your spam folder.
          </p>
          <div className="mt-8 flex flex-col gap-3">
            <Link to={signIn} state={signInState} className="flex items-center justify-center gap-2 w-full py-3.5 bg-green-950 text-white font-semibold rounded-xl hover:bg-green-900 transition-colors duration-300">
              Back to sign in
            </Link>
            <button type="button" onClick={() => setSentMessage("")} className="text-ui-button text-app-text-light hover:text-green-600 hover:underline">
              Use a different email address
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="text-center mb-10">
            <h1 className="text-gray-800 mb-3">Reset your password</h1>
            <p className="text-ui-body text-app-text-light">{who} and we'll send you a link to reset your password.</p>
          </div>
          <form onSubmit={submit} noValidate className="space-y-6" aria-busy={loading}>
            {error && <p role="alert" id="forgot-error" className="rounded-xl bg-red-50 p-3 text-ui-body text-red-700">{error}</p>}
            <div className="space-y-1">
              <label htmlFor="forgot-email" className="text-ui-label font-semibold text-gray-700 ml-1">Email Address</label>
              <div className="relative group">
                <MailIcon className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-app-text-light group-focus-within:text-green-600 transition-colors duration-300" aria-hidden="true" />
                <input
                  type="email"
                  id="forgot-email"
                  autoComplete="email"
                  maxLength={254}
                  value={email}
                  onChange={(event) => { setEmail(event.target.value); setError(""); }}
                  required
                  autoFocus
                  disabled={loading}
                  aria-invalid={!!error}
                  aria-describedby={error ? "forgot-error" : undefined}
                  placeholder="you@example.com"
                  className="w-full pl-12 pr-4 py-3 text-ui-field bg-white rounded-xl border border-app-border focus:border-green-500 focus:ring-2 focus:ring-green-500/20 outline-none transition-all duration-300 disabled:opacity-60"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center justify-center gap-2 w-full py-3.5 bg-green-950 text-white font-semibold rounded-xl hover:bg-green-900 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
            >
              {loading ? <><Loader2Icon className="animate-spin size-5" aria-hidden="true" />Sending...</> : "Send Reset Link"}
            </button>
          </form>
          <div className="mt-8 text-center">
            <Link to={signIn} state={signInState} className="inline-flex items-center gap-2 text-ui-button text-app-text-light hover:text-green-600 transition-colors duration-300">
              <ArrowLeftIcon className="size-4" aria-hidden="true" />Back to sign in
            </Link>
          </div>
        </>
      )}
    </AuthPageShell>
  );
}
