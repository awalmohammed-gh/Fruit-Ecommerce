/**
 * AdminLogin: the platform administration sign-in (feature: authentication). Module: pages/admin.
 * Shown only at the secret sign-in address (ADMIN_LOGIN_PATH, see routes/AdminEntry.tsx); `entry` is that address,
 * which the server needs with the sign-in. Signing in opens /admin/dashboard, which shows each operator their own work; AdminRoute sends an operator
 * without the dashboard on to the first page they may open.
 * API: through useAdminAuth (POST /api/auth/admin/login, which sets the HTTP-only adminToken cookie).
 */
import { useState, type SubmitEvent, type KeyboardEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  EyeIcon,
  EyeOffIcon,
  LoaderCircleIcon,
  LockIcon,
  MailIcon,
  ShieldCheckIcon,
} from "lucide-react";
import StoreIcon from "../../components/brand/StoreIcon";
import { useAdminAuth } from "../../context/AdminAuthContext";
import styles from "./AdminLogin.module.css";
import { errorMessage } from "../../components/toast/toast";

// Shown only at the secret sign-in address (ADMIN_LOGIN_PATH, see routes/AdminEntry); `entry` is that address,
// which the server needs with the sign-in.
export default function AdminLogin({ entry }: { entry: string }) {
  const { admin, loading: sessionLoading, login: adminLogin } = useAdminAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The code from the administrator's phone; asked for once the server says it is needed.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const destination = "/admin/dashboard";

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      if (await adminLogin(email, password, entry, needsCode ? code : undefined)) navigate(destination, { replace: true });
      else setNeedsCode(true);
    } catch (error) {
      setError(errorMessage(error, "Unable to sign in"));
      setCode("");
    } finally {
      setLoading(false);
    }
  };
  const trackCapsLock = (event: KeyboardEvent<HTMLInputElement>) =>
    setCapsLock(event.getModifierState("CapsLock"));
  if (admin && !sessionLoading) return <Navigate to={destination} replace />;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand} aria-label="GreenFarm home">
          <StoreIcon size={36} />
          <span>
            Green<strong>Farm</strong>
          </span>
        </Link>
        <Link to="/" className={styles.back}>
          <ArrowLeftIcon size={14} aria-hidden="true" />
          Back to store
        </Link>
      </header>
      <main className={styles.main}>
        <div className={styles.container}>
          <section className={styles.card} aria-labelledby="admin-login-title">
            <div className={styles.intro}>
              <span className={styles.icon}>
                <ShieldCheckIcon size={24} aria-hidden="true" />
              </span>
              <span className={styles.badge}>Admin access</span>
            </div>
            <p className={styles.eyebrow}>Store management</p>
            <h1 id="admin-login-title" className={styles.title}>
              {needsCode ? "Enter your code" : "Admin sign in"}
            </h1>
            <p className={styles.subtitle}>
              {needsCode
                ? "Open the code app on your phone and type the 6 digits for GreenFarm. Lost your phone? Type a backup code."
                : "Welcome back. Let’s get your store ready."}
            </p>
            {sessionLoading ? (
              <p role="status" className={styles.support}>
                Checking your session...
              </p>
            ) : (
              <>
                <form
                  onSubmit={handleSubmit}
                  className={styles.form}
                  aria-busy={loading}
                >
                  {needsCode && (
                    <div>
                      <label htmlFor="admin-code" className={styles.label}>
                        Code
                      </label>
                      <div className={styles.inputWrap}>
                        <ShieldCheckIcon
                          className={styles.inputIcon}
                          aria-hidden="true"
                        />
                        <input
                          id="admin-code"
                          autoFocus
                          autoComplete="one-time-code"
                          autoCapitalize="characters"
                          spellCheck={false}
                          required
                          maxLength={20}
                          disabled={loading}
                          value={code}
                          onChange={(event) => {
                            setCode(event.target.value);
                            setError("");
                          }}
                          placeholder="6 digits"
                          aria-invalid={!!error}
                          aria-describedby={
                            error ? "admin-login-error" : undefined
                          }
                          className={styles.input}
                        />
                      </div>
                    </div>
                  )}
                  {/* Still in the form while the code is asked for: they are sent together. */}
                  <div hidden={needsCode}>
                    <label htmlFor="admin-email" className={styles.label}>
                      Email address
                    </label>
                    <div className={styles.inputWrap}>
                      <MailIcon
                        className={styles.inputIcon}
                        aria-hidden="true"
                      />
                      <input
                        id="admin-email"
                        type="email"
                        autoComplete="username"
                        required
                        maxLength={254}
                        disabled={loading}
                        value={email}
                        onChange={(event) => {
                          setEmail(event.target.value);
                          setError("");
                        }}
                        placeholder="Enter your admin email"
                        aria-invalid={!!error}
                        aria-describedby={
                          error ? "admin-login-error" : undefined
                        }
                        className={styles.input}
                      />
                    </div>
                  </div>
                  <div hidden={needsCode}>
                    <label htmlFor="admin-password" className={styles.label}>
                      Password
                    </label>
                    <div className={styles.inputWrap}>
                      <LockIcon
                        className={styles.inputIcon}
                        aria-hidden="true"
                      />
                      <input
                        id="admin-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        required
                        disabled={loading}
                        value={password}
                        onChange={(event) => {
                          setPassword(event.target.value);
                          setError("");
                        }}
                        onKeyDown={trackCapsLock}
                        onKeyUp={trackCapsLock}
                        onBlur={() => setCapsLock(false)}
                        placeholder="Enter your password"
                        aria-invalid={!!error}
                        aria-describedby={
                          [
                            error ? "admin-login-error" : "",
                            capsLock ? "admin-caps-lock" : "",
                          ]
                            .filter(Boolean)
                            .join(" ") || undefined
                        }
                        className={`${styles.input} ${styles.passwordInput}`}
                      />
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => setShowPassword((shown) => !shown)}
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        aria-pressed={showPassword}
                        className={styles.toggle}
                      >
                        {showPassword ? (
                          <EyeOffIcon size={18} />
                        ) : (
                          <EyeIcon size={18} />
                        )}
                      </button>
                    </div>
                    {capsLock && (
                      <p id="admin-caps-lock" className={styles.capsLock}>
                        Caps Lock is on
                      </p>
                    )}
                  </div>
                  {error && (
                    <p
                      id="admin-login-error"
                      role="alert"
                      className={styles.error}
                    >
                      {error}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className={styles.submit}
                  >
                    {loading ? (
                      <>
                        <LoaderCircleIcon
                          className={styles.spinner}
                          aria-hidden="true"
                        />
                        Signing in...
                      </>
                    ) : (
                      <>
                        Sign in to dashboard
                        <ArrowRightIcon aria-hidden="true" />
                      </>
                    )}
                  </button>
                  {needsCode && (
                    <button
                      type="button"
                      disabled={loading}
                      className={styles.startAgain}
                      onClick={() => {
                        setNeedsCode(false);
                        setCode("");
                        setPassword("");
                        setError("");
                      }}
                    >
                      Use another account
                    </button>
                  )}
                </form>
              </>
            )}
            <div className={styles.cardFooter}>
              <LockIcon size={12} aria-hidden="true" />
              For authorized store administrators
            </div>
          </section>
          <p className={styles.support}>
            Shopping with us? <Link to="/login">Customer sign in</Link>
          </p>
        </div>
      </main>
      <footer className={styles.footer}>GreenFarm · Store management</footer>
    </div>
  );
}
