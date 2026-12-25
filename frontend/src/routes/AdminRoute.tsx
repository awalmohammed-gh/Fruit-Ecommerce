/** Admin route shell. Makes first-password rotation, the required second step and permission-aware landing discoverable. */
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAdminAuth } from "../context/AdminAuthContext";
import NotFound from "../pages/NotFound";
import { adminLanding } from "../pages/admin/lib/navigation";
import { adminLocked } from "../frontApisRoute/auth";

// Admin pages. Reads only the admin session; a customer or delivery partner sign-in never counts.
// While the session is being checked the admin layout already shows (sidebar and header), with a loader
// in the content area only; see AdminLayout. Without an admin sign-in the address shows the store's
// not-found page rather than pointing to the sign-in, whose address is secret (ADMIN_LOGIN_PATH).
export default function AdminRoute() {
  const { admin, loading } = useAdminAuth();
  const { pathname, search } = useLocation();
  if (!loading && admin) {
    const landing = adminLanding(admin);
    const path = pathname.replace(/\/$/, "");
    if (adminLocked(admin) && (path !== "/admin/settings" || new URLSearchParams(search).get("section") !== "security"))
      return <Navigate to={landing} replace />;
    // The dashboard is everyone's, with the parts they are in charge of; without any permission there is nothing to show.
    if (path === "/admin" || (path === "/admin/dashboard" && landing !== path))
      return <Navigate to={landing} replace />;
  }
  if (loading || admin) return <Outlet />;
  return <NotFound />;
}
