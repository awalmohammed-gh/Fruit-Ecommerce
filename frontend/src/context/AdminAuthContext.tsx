/** Restores the platform operator session and updates the current profile after password rotation. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { authApi, type AdminAccount } from "../frontApisRoute/auth";
import { adminSettingsApi } from "../frontApisRoute/adminSettings";
import type { ProfileInput } from "../frontApisRoute/auth";
import { SESSION_CHANGED_EVENT, SESSION_ENDED_EVENT, announceSessionChange, type Account } from "../frontApisRoute/session";
import { ApiError } from "../frontApisRoute/client";
import { RECONNECTED_EVENT } from "../pwa/connection";
import { retryWait } from "../utils/signInCheck";
import { pushRemembered } from "../pwa/pushMemory";
export type { AdminAccount } from "../frontApisRoute/auth";

/** The admin signed in at the secret sign-in address (the adminToken cookie). Never a customer. */
interface AdminAuth {
  admin: AdminAccount | null; isAuthenticated: boolean; loading: boolean;
  /** `entry`: the secret sign-in address the form was opened at; the server refuses admin sign-ins without it.
   *  Gives null when the details are right but this administrator must also send a `code` from their phone. */
  login: (email: string, password: string, entry: string, code?: string) => Promise<AdminAccount | null>;
  /** The secret sign-in address was confirmed: check for an existing admin sign-in there as on admin pages. */
  enterSignIn: (path: string) => void;
  /** The current page is the confirmed secret sign-in address (its address can't be listed anywhere in the app). */
  onSignInPage: boolean;
  /** `everywhere`: on every device the account is signed in on, not only this one. */
  logout: (everywhere?: boolean) => Promise<void>;
  updateProfile: (input: ProfileInput) => Promise<void>;
  changePassword: (current: string, next: string, confirmation: string) => Promise<string>;
  /** The second sign-in step's first code: turns it on, opens a dashboard that was waiting for it, and gives the backup codes. */
  enableTwoStep: (code: string) => Promise<string[]>;
  /** Turns the second step off; where it is required the dashboard then waits on Settings, Security until it is on again. */
  disableTwoStep: (password: string, code: string) => Promise<void>;
}
const AdminAuthContext = createContext<AdminAuth | undefined>(undefined);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const [signInPath, setSignInPath] = useState<string | null>(null);
  const onSignInPage = pathname === signInPath;
  const inWorkspace = /^\/admin(?:\/|$)/.test(pathname) || onSignInPage;
  const [attempt, setAttempt] = useState(0);
  const [checkedAttempt, setCheckedAttempt] = useState(-1);
  const [admin, setAdmin] = useState<AdminAccount | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [retries, setRetries] = useState(0);

  // On load (and refresh) of an admin page, and when another tab signs the admin in or out. Only the server saying
  // "signed out" (401) signs the page out; a busy or slow server is asked again (utils/signInCheck.ts) while the page waits.
  useEffect(() => {
    if (!inWorkspace || checkedAttempt === attempt) return;
    let active = true;
    let timer: number | undefined;
    authApi.adminCurrent().then(({ admin }) => {
      if (!active) return;
      setAdmin(admin); setUnreachable(false); setRetries(0); setCheckedAttempt(attempt);
    }).catch((failure: unknown) => {
      if (!active) return;
      const status = failure instanceof ApiError ? failure.status : -1;
      const wait = retryWait(status, retries);
      if (wait !== null) {
        timer = window.setTimeout(() => { setRetries((value) => value + 1); setAttempt((value) => value + 1); }, wait);
        return;
      }
      setAdmin(null); setUnreachable(status === 0); setRetries(0); setCheckedAttempt(attempt);
    });
    return () => { active = false; window.clearTimeout(timer); };
  }, [inWorkspace, attempt, checkedAttempt, retries]);

  // The check couldn't reach the server (offline or server down): check again once the connection is back.
  useEffect(() => {
    if (!unreachable) return;
    const recheck = () => setAttempt((value) => value + 1);
    window.addEventListener(RECONNECTED_EVENT, recheck);
    return () => window.removeEventListener(RECONNECTED_EVENT, recheck);
  }, [unreachable]);

  useEffect(() => {
    const ended = (event: Event) => { if ((event as CustomEvent<Account>).detail === "admin") setAdmin(null); };
    const changed = (event: Event) => {
      if ((event as CustomEvent<Account>).detail !== "admin") return;
      setAdmin(null);
      setAttempt((value) => value + 1);
    };
    window.addEventListener(SESSION_ENDED_EVENT, ended);
    window.addEventListener(SESSION_CHANGED_EVENT, changed);
    return () => {
      window.removeEventListener(SESSION_ENDED_EVENT, ended);
      window.removeEventListener(SESSION_CHANGED_EVENT, changed);
    };
  }, []);

  const login = async (email: string, password: string, entry: string, code?: string) => {
    const result = await authApi.adminLogin(email, password, entry, code);
    if (result.needsCode) return null;
    setAdmin(result.admin);
    setCheckedAttempt(attempt);
    announceSessionChange("admin");
    return result.admin;
  };
  const logout = async (everywhere = false) => {
    // This browser stops receiving the account's push notifications, so the next person here doesn't see them.
    if (pushRemembered("admin")) await import("../pwa/push").then(({ forgetDevice }) => forgetDevice("admin")).catch(() => undefined);
    await (everywhere ? authApi.adminLogoutEverywhere() : authApi.adminLogout());
    setAdmin(null);
    setCheckedAttempt(attempt);
    announceSessionChange("admin");
  };
  const updateProfile = async (input: ProfileInput) => {
    setAdmin((await adminSettingsApi.profile(input)).admin);
    announceSessionChange("admin");
  };
  const changePassword = async (current: string, next: string, confirmation: string) => {
    const result = await adminSettingsApi.password(current, next, confirmation);
    setAdmin(result.admin);
    announceSessionChange("admin");
    return result.message;
  };
  const enableTwoStep = async (code: string) => {
    const result = await adminSettingsApi.enableTwoStep(code);
    setAdmin(result.admin);
    announceSessionChange("admin");
    return result.backupCodes;
  };
  const disableTwoStep = async (password: string, code: string) => {
    setAdmin((await adminSettingsApi.disableTwoStep(password, code)).admin);
    announceSessionChange("admin");
  };

  return (
    <AdminAuthContext.Provider value={{ admin, isAuthenticated: !!admin, loading: checkedAttempt !== attempt, login, logout, updateProfile, changePassword, enableTwoStep, disableTwoStep, enterSignIn: setSignInPath, onSignInPage }}>
      {children}
    </AdminAuthContext.Provider>
  );
}
// eslint-disable-next-line react-refresh/only-export-components
export function useAdminAuth(): AdminAuth {
  const context = useContext(AdminAuthContext);
  if (!context) throw new Error("useAdminAuth must be used within AdminAuthProvider");
  return context;
}
