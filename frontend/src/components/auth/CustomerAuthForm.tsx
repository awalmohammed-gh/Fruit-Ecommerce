/**
 * CustomerAuthForm: customer sign-in and sign-up (feature: authentication). Module: components/auth; shared by the
 * /login page, the cart sign-in dialog and Seller Center's sign-in.
 *
 * Sign-up creates the account only once the code emailed to the address is entered (with a countdown before a new
 * code can be sent). The server's own messages (e.g. "This email is already registered") are shown on the form.
 * Props: initialMode, heading ("h1" on a page, "h2" in a dialog), headingId, notice, onModeChange, onBusyChange, onSuccess.
 * Hooks: useCustomerAuth (login, sign-up and verification, which set the HTTP-only session cookie on the server).
 */
import React, { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, EyeIcon, EyeOffIcon, Loader2Icon, Lock, MailIcon, UserIcon } from "lucide-react";
import toast, { errorMessage } from "../toast/toast";
import { useCustomerAuth, type SignUpVerification } from "../../context/CustomerAuthContext";
import { ApiError } from "../../frontApisRoute/client";
import { signInReturnPath } from "../../utils/customerRedirect";

interface Props {
  initialMode?: "login" | "signup";
  /** "h1" on the sign-in page, "h2" inside a dialog (whose title it is, via headingId). */
  heading?: "h1" | "h2";
  headingId?: string;
  /** Shown above the form, e.g. why the shopper is being asked to sign in. */
  notice?: ReactNode;
  /** The shopper switched between signing in and signing up. */
  onModeChange?: (mode: "login" | "signup") => void;
  onBusyChange?: (busy: boolean) => void;
  /** After signing in or creating an account. The customer session is already updated. */
  onSuccess?: () => void;
}

// Customer sign-in and sign-up, shared by the /login page and the sign-in dialog.
export default function CustomerAuthForm({ initialMode = "login", heading: Heading = "h1", headingId, notice, onModeChange, onBusyChange, onSuccess }: Props) {
  const [isLoginState, setIsLoginState] = useState(initialMode !== "signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The eye button in the password field shows what was typed, until it is pressed again.
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // After "Sign Up": the account is created only once the code emailed to this address is entered.
  const [verification, setVerification] = useState<SignUpVerification | null>(null);
  const [code, setCode] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const { login, register, verifySignUp, resendSignUpCode } = useCustomerAuth();
  const from = signInReturnPath(useLocation());

  const busy = (value: boolean) => { setLoading(value); onBusyChange?.(value); };
  const awaitCode = (next: SignUpVerification) => {
    setVerification(next);
    setCode("");
    setNow(Date.now());
    setResendAt(Date.now() + next.resendIn * 1000);
  };
  // The countdown on "Send a new code".
  useEffect(() => {
    if (!verification) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [verification]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const welcome = () => {
    toast.success("Account created", { description: "Welcome to GreenFarm." });
    busy(false);
    onSuccess?.();
  };
  // The server's own message (e.g. "This email is already registered"), shown on the form and as a toast. When no
  // sign-up is waiting any more (finished, abandoned long ago, or its details were replaced), the shopper goes back to the form.
  const failed = (error: unknown, fallback: string) => {
    const message = errorMessage(error, fallback);
    setError(message);
    toast.error(message);
    if (error instanceof ApiError && (error.reason === "restart" || error.reason === "changed")) setVerification(null);
    busy(false);
  };

  const handleSubmit = async (e: React.SubmitEvent) => {
    e.preventDefault();
    busy(true);
    setError("");
    try {
      if (isLoginState) {
        const signedIn = await login(email, password);
        toast.success(`Welcome back, ${signedIn.fullName.split(" ")[0]}`);
        busy(false);
        onSuccess?.();
        return;
      }
      const result = await register({ fullName: name.trim(), email, phone, password });
      if ("user" in result) return welcome();
      awaitCode(result.verification);
      busy(false);
    } catch (error) {
      failed(error, isLoginState ? "Unable to sign in" : "Unable to create your account");
    }
  };

  const handleVerify = async (e: React.SubmitEvent) => {
    e.preventDefault();
    if (!verification) return;
    busy(true);
    setError("");
    try {
      await verifySignUp(verification.email, code, password);
      welcome();
    } catch (error) {
      setCode("");
      failed(error, "Unable to confirm your email");
    }
  };

  const handleResend = async () => {
    if (!verification) return;
    busy(true);
    setError("");
    try {
      awaitCode(await resendSignUpCode(verification.email));
      toast.success("New code sent", { description: `Check ${verification.email}` });
      busy(false);
    } catch (error) {
      failed(error, "Unable to send a new code");
    }
  };

  if (verification) return (
    <>
      <div className="text-center mb-10">
        <Heading id={headingId} className="text-gray-800 mb-3">Check your email</Heading>
        <p className="text-ui-body text-app-text-light">
          We sent a 6-digit code to <strong className="text-gray-800 break-all">{verification.email}</strong>. Enter it below to finish creating your account.
        </p>
      </div>

      <form onSubmit={handleVerify} className="space-y-6">
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-ui-body text-red-700">{error}</p>}
        <div className="space-y-1">
          <label htmlFor="signup-code" className="text-ui-label font-semibold text-gray-700 ml-1">Verification code</label>
          <input
            id="signup-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            required
            autoFocus
            placeholder="000000"
            aria-describedby="signup-code-help"
            className="w-full px-4 py-3 text-center text-2xl font-semibold tracking-[0.5em] bg-white rounded-xl border border-app-border focus:border-green-500 focus:ring-2 focus:ring-green-500/20 outline-none transition-all duration-300"
          />
          <p id="signup-code-help" className="text-ui-caption text-app-text-light ml-1">The code expires in 10 minutes. Check your spam folder if you can't find the email.</p>
        </div>

        <button
          className="flex items-center justify-center gap-2 w-full py-3.5 bg-green-950 text-white font-semibold rounded-xl hover:bg-green-900 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl transform hover:scale-[1.02]"
          disabled={loading || code.length !== 6}
          type="submit"
        >
          {loading ? <Loader2Icon className="animate-spin size-5" /> : "Verify and create account"}
        </button>
      </form>

      <div className="mt-6 flex flex-col items-center gap-3 text-ui-button">
        <p className="text-app-text-light">
          Didn't get it?{" "}
          <button type="button" onClick={handleResend} disabled={loading || resendIn > 0}
            className="font-semibold text-app-orange-dark hover:text-orange-800 hover:underline disabled:text-app-text-light disabled:no-underline disabled:cursor-not-allowed">
            {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
          </button>
        </p>
        <button type="button" disabled={loading} onClick={() => { setVerification(null); setError(""); }}
          className="inline-flex items-center gap-1.5 text-app-text-light hover:text-green-600 hover:underline disabled:opacity-50">
          <ArrowLeft className="size-4" aria-hidden="true" /> Use a different email
        </button>
      </div>
    </>
  );

  return (
    <>
      <div className="text-center mb-10">
        <Heading id={headingId} className="text-gray-800 mb-3">
          {isLoginState ? "Sign in to your account" : "Create an account"}
        </Heading>
        <p className="text-ui-body text-app-text-light">
          {isLoginState
            ? "Don't have an account?"
            : "Already have an account?"}{" "}
          <button
            type="button"
            className="gf-tap text-app-orange-dark ml-1 font-semibold hover:text-orange-800 transition-all duration-300 hover:underline"
            disabled={loading}
            onClick={() => { setIsLoginState(!isLoginState); setError(""); onModeChange?.(isLoginState ? "signup" : "login"); }}
          >
            {isLoginState ? "Create one" : "Sign in"}
          </button>
        </p>
      </div>

      {notice}

      {/* Login form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-ui-body text-red-700">{error}</p>}
        {!isLoginState && (
          <div className="space-y-1">
            <label htmlFor="register-name" className="text-ui-label font-semibold text-gray-700 ml-1">
              Full Name
            </label>
            <div className="relative group">
              <UserIcon className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-app-text-light group-focus-within:text-green-600 transition-colors duration-300" />
              <input
                type="text"
                id="register-name"
                autoComplete="name"
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Mohammed Awal"
                className="w-full pl-12 pr-4 py-3 text-ui-field bg-white rounded-xl border border-app-border focus:border-green-500 focus:ring-2 focus:ring-green-500/20 outline-none transition-all duration-300"
              />
            </div>
          </div>
        )}

        {!isLoginState && <div className="space-y-1">
          <label htmlFor="register-phone" className="text-ui-label font-semibold text-gray-700 ml-1">Phone (optional)</label>
          <input id="register-phone" type="tel" autoComplete="tel" maxLength={25} value={phone} onChange={(event) => setPhone(event.target.value)}
            placeholder="e.g. 024 123 4567" className="w-full px-4 py-3 text-ui-field bg-white rounded-xl border border-app-border focus:ring-2 focus:ring-green-500/20 outline-none" />
        </div>}

        <div className="space-y-1">
          <label htmlFor="auth-email" className="text-ui-label font-semibold text-gray-700 ml-1">
            Email Address
          </label>
          <div className="relative group">
            <MailIcon className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-app-text-light group-focus-within:text-green-600 transition-colors duration-300" />
            <input
              type="email"
              id="auth-email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@example.com"
              className="w-full pl-12 pr-4 py-3 text-ui-field bg-white rounded-xl border border-app-border focus:border-green-500 focus:ring-2 focus:ring-green-500/20 outline-none transition-all duration-300"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="auth-password" className="text-ui-label font-semibold text-gray-700 ml-1">
            Password
          </label>
          <div className="relative group">
            <Lock className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-app-text-light group-focus-within:text-green-600 transition-colors duration-300" />
            <input
              type={showPassword ? "text" : "password"}
              id="auth-password"
              autoComplete={isLoginState ? "current-password" : "new-password"}
              minLength={isLoginState ? undefined : 8}
              maxLength={72}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="••••••••"
              className="w-full pl-12 pr-12 py-3 text-ui-field bg-white rounded-xl border border-app-border focus:border-green-500 focus:ring-2 focus:ring-green-500/20 outline-none transition-all duration-300"
            />
            <button type="button" onClick={() => setShowPassword((shown) => !shown)} disabled={loading}
              aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 grid size-10 place-items-center rounded-lg text-app-text-light hover:text-green-700 focus-visible:outline-2 focus-visible:outline-green-600 disabled:opacity-50">
              {showPassword ? <EyeOffIcon className="size-5" aria-hidden="true" /> : <EyeIcon className="size-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        <button
          className="flex items-center justify-center gap-2 w-full py-3.5 bg-green-950 text-white font-semibold rounded-xl hover:bg-green-900 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl transform hover:scale-[1.02]"
          disabled={loading}
          type="submit"
        >
          {loading ? (
            <Loader2Icon className="animate-spin size-5" />
          ) : isLoginState ? (
            "Sign In"
          ) : (
            "Sign Up"
          )}
        </button>
      </form>

      {isLoginState && (
        <div className="mt-6 text-center">
          {/* The email typed so far goes along, so the shopper doesn't type it twice, and so does the page to come back to. */}
          <Link to="/forgot-password" state={{ email: email.trim(), from }} className="gf-tap text-ui-button text-app-text-light hover:text-green-600 hover:underline transition-colors duration-300">
            Forgot your password?
          </Link>
        </div>
      )}
    </>
  );
}
