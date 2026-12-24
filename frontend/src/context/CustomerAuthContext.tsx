/**
 * CustomerAuthContext: the signed-in shopper (context provider, feature: authentication). Module: context; provided
 * once in App. Only ever a customer: the admin and delivery partners have their own contexts.
 *
 * The customerToken cookie is HTTP-only, so the server says who is signed in (on load, on reconnecting and when another
 * tab signs in or out). Offers sign-in, sign-up with an emailed code, sign-out, profile, photo, preferences and password.
 * Data isolation: when another tab changes the account, the user is cleared at once, so pages under CustomerRoute
 * unmount before the new account's data loads. Showing or hiding pages here never grants access: the server checks
 * every request.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { authApi, type AuthUser, type ProfileInput, type RegisterInput, type CustomerPreferences, type SignUpVerification } from "../frontApisRoute/auth";
import { ApiError } from "../frontApisRoute/client";
import { SESSION_CHANGED_EVENT, SESSION_ENDED_EVENT, announceSessionChange, type Account } from "../frontApisRoute/session";
import { RECONNECTED_EVENT } from "../pwa/connection";
import { errorMessage } from "../components/toast/toast";
import { pushRemembered } from "../pwa/pushMemory";
export type { AuthUser, SignUpVerification } from "../frontApisRoute/auth";

/** The signed-in shopper. Only ever a customer; the admin and delivery partners have their own contexts. */
interface CustomerAuth {
  user: AuthUser | null; isAuthenticated: boolean; loading: boolean; error: string | null;
  /** True after the shopper pressed Sign out (not when a session simply expired). */
  signedOut: boolean;
  retrySession: () => void;
  login: (email: string, password: string) => Promise<AuthUser>;
  /** Emails a code to confirm the address ({ verification }); signs in at once only where the server has no email. */
  register: (input: RegisterInput) => Promise<{ user: AuthUser } | { verification: SignUpVerification }>;
  /** Creates the account with the emailed code and signs in. */
  verifySignUp: (email: string, code: string, password: string) => Promise<AuthUser>;
  resendSignUpCode: (email: string) => Promise<SignUpVerification>;
  /** `everywhere`: on every device the account is signed in on, not only this one. */
  logout: (everywhere?: boolean) => Promise<void>;
  updateProfile: (input: ProfileInput) => Promise<void>;
  uploadAvatar: (file: File, onProgress?: (percent: number) => void) => Promise<void>;
  removeAvatar: () => Promise<void>;
  updatePreferences: (input: Partial<CustomerPreferences>) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}
const CustomerAuthContext = createContext<CustomerAuth | undefined>(undefined);

export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const storefront = !/^\/admin(?:\/|$)/.test(pathname)
    && (!/^\/delivery(?:-partner)?(?:\/|$)/.test(pathname) || /^\/delivery-partner\/(?:apply|status)\/?$/.test(pathname));
  // The customerToken cookie is HTTP-only, so only the server can say whether someone is signed in.
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [checkedAttempt, setCheckedAttempt] = useState(-1);
  const [signedOut, setSignedOut] = useState(false);

  // On load (and refresh), and when another tab signs in or out: ask the server who is signed in.
  useEffect(() => {
    if (!storefront || checkedAttempt === attempt) return;
    let active = true;
    authApi.current().then(({ user }) => { if (active) { setUser(user); setError(null); } })
      .catch((failure: unknown) => {
        if (!active) return;
        setUser(null);
        // 401: the sign-in expired and the server cleared its cookie, so this browser is simply signed out.
        setError(failure instanceof ApiError && failure.status === 401 ? null : errorMessage(failure, "Unable to check your session"));
      }).finally(() => { if (active) { setCheckedAttempt(attempt); setLoading(false); } });
    return () => { active = false; };
  }, [attempt, checkedAttempt, storefront]);

  // The check couldn't reach the server (offline or server down): check again once the connection is back.
  useEffect(() => {
    if (!error) return;
    const recheck = () => { setLoading(true); setAttempt((value) => value + 1); };
    window.addEventListener(RECONNECTED_EVENT, recheck);
    return () => window.removeEventListener(RECONNECTED_EVENT, recheck);
  }, [error]);

  useEffect(() => {
    const ended = (event: Event) => { if ((event as CustomEvent<Account>).detail === "customer") setUser(null); };
    const changed = (event: Event) => {
      if ((event as CustomEvent<Account>).detail !== "customer") return;
      // Shared cookies may now belong to a different shopper; hide the previous shopper's data at once.
      setUser(null);
      setLoading(true);
      setAttempt((value) => value + 1);
    };
    window.addEventListener(SESSION_ENDED_EVENT, ended);
    window.addEventListener(SESSION_CHANGED_EVENT, changed);
    return () => {
      window.removeEventListener(SESSION_ENDED_EVENT, ended);
      window.removeEventListener(SESSION_CHANGED_EVENT, changed);
    };
  }, []);

  const signedIn = (result: { user: AuthUser }) => {
    setCheckedAttempt(attempt);
    setLoading(false);
    setUser(result.user);
    setSignedOut(false);
    setError(null);
    announceSessionChange("customer");
    return result.user;
  };
  const login = async (email: string, password: string) => signedIn(await authApi.login(email, password));
  const register = async (input: RegisterInput) => {
    const result = await authApi.register(input);
    return "verification" in result ? { verification: result.verification } : { user: signedIn(result) };
  };
  const verifySignUp = async (email: string, code: string, password: string) => signedIn(await authApi.verifySignUp(email, code, password));
  const resendSignUpCode = async (email: string) => (await authApi.resendSignUpCode(email)).verification;
  const logout = async (everywhere = false) => {
    // This browser stops receiving the account's push notifications, so the next person here doesn't see them.
    if (pushRemembered("customer")) await import("../pwa/push").then(({ forgetDevice }) => forgetDevice("customer")).catch(() => undefined);
    await (everywhere && user ? authApi.logoutEverywhere(user._id) : authApi.logout());
    setCheckedAttempt(attempt);
    setLoading(false);
    setSignedOut(true);
    setUser(null);
    announceSessionChange("customer");
  };
  const updateAccount = async (request: (ownerId: string) => Promise<{ user: AuthUser }>) => {
    if (!user) throw new Error('Please sign in again');
    const ownerId = user._id;
    const result = await request(ownerId);
    // An upload can complete after sign-out or a shared-cookie account switch.
    setUser((current) => current?._id === ownerId ? result.user : current);
  };
  const updateProfile = (input: ProfileInput) => updateAccount((ownerId) => authApi.updateProfile(input, ownerId));
  const uploadAvatar = (file: File, onProgress?: (percent: number) => void) => updateAccount((ownerId) => authApi.uploadAvatar(file, ownerId, onProgress));
  const removeAvatar = () => updateAccount(authApi.removeAvatar);
  const updatePreferences = (input: Partial<CustomerPreferences>) => updateAccount((ownerId) => authApi.preferences(input, ownerId));
  // A password change ends every other sign-in and gives this browser a fresh one.
  const changePassword = async (current: string, next: string) => {
    await updateAccount((ownerId) => authApi.changePassword(current, next, ownerId));
    announceSessionChange('customer');
  };

  return (
    <CustomerAuthContext.Provider value={{
      user, isAuthenticated: !!user, loading, error, signedOut,
      retrySession: () => { setLoading(true); setAttempt((value) => value + 1); },
      login, register, verifySignUp, resendSignUpCode, logout, updateProfile, uploadAvatar, removeAvatar, updatePreferences, changePassword,
    }}>{children}</CustomerAuthContext.Provider>
  );
}
// eslint-disable-next-line react-refresh/only-export-components
export function useCustomerAuth() {
  const context = useContext(CustomerAuthContext);
  if (!context) throw new Error("useCustomerAuth must be used within CustomerAuthProvider");
  return context;
}
