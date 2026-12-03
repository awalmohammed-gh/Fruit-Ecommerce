import { Outlet } from "react-router-dom";
import { useAdminAuth } from "../context/AdminAuthContext";
import StoreNotFound from "./StoreNotFound";

// Admin pages. Reads only the admin session; a customer or delivery partner sign-in never counts.
// While the session is being checked the admin layout already shows (sidebar and header), with a loader
// in the content area only; see AdminLayout. Without an admin sign-in the address shows the store's
// not-found page rather than pointing to the sign-in, whose address is secret (ADMIN_LOGIN_PATH).
export default function AdminRoute() {
  const { admin, loading } = useAdminAuth();
  if (loading || admin) return <Outlet />;
  return <StoreNotFound />;
}
