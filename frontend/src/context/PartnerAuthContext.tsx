/**
 * PartnerAuthContext: the signed-in delivery partner (context provider, feature: delivery partner portal). Module:
 * context; provided for the /delivery-partner pages. Never a customer or the admin: partners have their own cookie
 * (deliveryPartnerToken) and sign-in at /delivery-partner/login.
 * Checks the session on load, on reconnecting and when another tab signs in or out; a 401 or 403 (suspended) signs the
 * partner out. Offers login, activation, logout and profile updates (deliveryApi).
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ApiError } from "../frontApisRoute/client";
import { deliveryApi, PARTNER_BLOCKED_EVENT, type PartnerApplication, type PartnerProfileInput } from "../frontApisRoute/delivery";
import { SESSION_CHANGED_EVENT, SESSION_ENDED_EVENT, announceSessionChange, type Account } from "../frontApisRoute/session";
import { RECONNECTED_EVENT } from "../pwa/connection";
import { errorMessage } from "../components/toast/toast";
import { pushRemembered } from "../pwa/pushMemory";

/** The delivery partner signed in via /delivery-partner/login (the deliveryPartnerToken cookie). Never a customer or the admin. */
interface PartnerAuth {
  partner: PartnerApplication | null; isAuthenticated: boolean; loading: boolean; error: string | null;
  login: (email: string, password: string) => Promise<void>;
  activate: (email: string, reference: string, password: string) => Promise<void>;
  /** `everywhere`: on every device the account is signed in on, not only this one. */
  logout: (everywhere?: boolean) => Promise<void>;
  updateProfile: (input: Partial<PartnerProfileInput>) => Promise<string>;
  /** Re-reads the partner when the API refuses a request or a session check fails. */
  refresh: () => void;
}
const PartnerAuthContext = createContext<PartnerAuth | undefined>(undefined);

export function PartnerAuthProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const inWorkspace = /^\/delivery-partner(?:\/|$)/.test(pathname) && !/^\/delivery-partner\/(?:apply|status)\/?$/.test(pathname);
  const [checkedAttempt, setCheckedAttempt] = useState(-1);
  const [partner, setPartner] = useState<PartnerApplication | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);

  // On load (and refresh) of a driver page, and when the partner signs in or out in another tab.
  useEffect(() => {
    if (!inWorkspace || checkedAttempt === attempt) return;
    let active = true;
    deliveryApi.me().then(({ partner }) => { if (active) { setPartner(partner); setError(null); } })
      .catch((failure: unknown) => {
        if (!active) return;
        setPartner(null);
        // 401: signed out or expired. 403: suspended or no longer allowed in. Either way, back to sign-in.
        if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) setError(null);
        else setError(errorMessage(failure, "Unable to check your session"));
      }).finally(() => { if (active) setCheckedAttempt(attempt); });
    return () => { active = false; };
  }, [inWorkspace, attempt, checkedAttempt]);

  // The check couldn't reach the server (offline or server down): check again once the connection is back.
  useEffect(() => {
    if (!error) return;
    window.addEventListener(RECONNECTED_EVENT, refresh);
    return () => window.removeEventListener(RECONNECTED_EVENT, refresh);
  }, [error, refresh]);

  useEffect(() => {
    const ended = (event: Event) => { if ((event as CustomEvent<Account>).detail === "partner") setPartner(null); };
    const changed = (event: Event) => {
      if ((event as CustomEvent<Account>).detail !== "partner") return;
      setPartner(null);
      refresh();
    };
    window.addEventListener(SESSION_ENDED_EVENT, ended);
    window.addEventListener(SESSION_CHANGED_EVENT, changed);
    window.addEventListener(PARTNER_BLOCKED_EVENT, refresh);
    return () => {
      window.removeEventListener(SESSION_ENDED_EVENT, ended);
      window.removeEventListener(SESSION_CHANGED_EVENT, changed);
      window.removeEventListener(PARTNER_BLOCKED_EVENT, refresh);
    };
  }, [refresh]);

  const signedIn = (result: { partner: PartnerApplication }) => {
    setPartner(result.partner);
    setError(null);
    setCheckedAttempt(attempt);
    announceSessionChange("partner");
  };
  const login = async (email: string, password: string) => signedIn(await deliveryApi.login(email, password));
  const activate = async (email: string, reference: string, password: string) => signedIn(await deliveryApi.activate(email, reference, password));
  const logout = async (everywhere = false) => {
    // This browser stops receiving the account's push notifications, so the next person here doesn't see them.
    if (pushRemembered("partner")) await import("../pwa/push").then(({ forgetDevice }) => forgetDevice("partner")).catch(() => undefined);
    await (everywhere ? deliveryApi.logoutEverywhere() : deliveryApi.logout());
    setPartner(null);
    setCheckedAttempt(attempt);
    announceSessionChange("partner");
  };
  const updateProfile = async (input: Partial<PartnerProfileInput>) => {
    const { partner: updated, message } = await deliveryApi.updateProfile(input);
    setPartner((current) => current?._id === updated._id ? updated : current);
    return message;
  };

  return (
    <PartnerAuthContext.Provider value={{ partner, isAuthenticated: !!partner, loading: checkedAttempt !== attempt, error, login, activate, logout, updateProfile, refresh }}>
      {children}
    </PartnerAuthContext.Provider>
  );
}
// eslint-disable-next-line react-refresh/only-export-components
export function usePartnerAuth(): PartnerAuth {
  const context = useContext(PartnerAuthContext);
  if (!context) throw new Error("usePartnerAuth must be used within PartnerAuthProvider");
  return context;
}
