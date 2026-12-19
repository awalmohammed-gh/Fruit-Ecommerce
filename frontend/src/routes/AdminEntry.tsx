/**
 * AdminEntry: decides whether a one-segment address is the secret admin sign-in (asked of the server) or the store's
 * not-found page. Module: routes; mounted in App.tsx for unknown one-segment addresses. See the JSDoc below.
 */
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import Loading from "../components/card/Loading";
import { authApi } from "../frontApisRoute/auth";
import { useAdminAuth } from "../context/AdminAuthContext";
import { lazyPage } from "../utils/lazyPage";
import StoreNotFound from "./StoreNotFound";

const AdminLogin = lazyPage(() => import("../pages/admin/AdminLogin"));
// Addresses the server confirmed during this visit, so coming back to the form doesn't ask again.
const confirmed = new Set<string>();
const decoded = (pathname: string) => { try { return decodeURIComponent(pathname); } catch { return pathname; } };

/**
 * Any one-segment address that isn't a store page. The admin sign-in lives at a secret address
 * (ADMIN_LOGIN_PATH) that only the server knows, so the address is checked there: the sign-in form when it
 * matches, the store's not-found page otherwise (also when the server can't be reached).
 */
export default function AdminEntry() {
  const { pathname } = useLocation();
  const { enterSignIn } = useAdminAuth();
  const [answer, setAnswer] = useState<{ pathname: string; entry: boolean } | null>(null);
  const known = confirmed.has(pathname);

  useEffect(() => {
    if (known) { enterSignIn(pathname); return; }
    let active = true;
    void authApi.isAdminEntry(decoded(pathname)).then((entry) => {
      if (!active) return;
      if (entry) { confirmed.add(pathname); enterSignIn(pathname); }
      setAnswer({ pathname, entry });
    });
    return () => { active = false; };
  }, [pathname, known, enterSignIn]);

  if (known) return <AdminLogin entry={decoded(pathname)} />;
  if (answer?.pathname !== pathname) return <Loading fullScreen />;
  return answer.entry ? <AdminLogin entry={decoded(pathname)} /> : <StoreNotFound />;
}
