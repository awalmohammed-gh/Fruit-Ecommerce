/**
 * CustomerRoute: the route guard for pages that need a signed-in customer (feature: authentication). Module: routes.
 * See the JSDoc below. It decides only what to show; the server authorizes every request.
 */
import { Navigate, Outlet, useLocation, useOutletContext } from "react-router-dom";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import Loading from "../components/card/Loading";
import { SettingsSkeleton } from '../components/settings/SettingsUi';

/**
 * Guard for pages that need a signed-in customer account: checkout, orders, addresses, account, and the seller
 * pages (Seller Center's /seller and the /seller/:slug workspaces). Reads only the customer session; the server
 * authorizes every request again, so this only decides what to show.
 * Props (Seller Center, Phase A): signInPath, where a signed-out visitor is sent to sign in ("/login" by default;
 * Seller Center uses "/sell/sign-in"), and signedOutPath, where pressing Sign out on one of these pages lands
 * ("/" by default; Seller Center uses "/sell").
 */
export default function CustomerRoute({ signInPath = "/login", signedOutPath = "/" }: { signInPath?: string; signedOutPath?: string }) {
  const { user, loading, error, retrySession, signedOut } = useCustomerAuth();
  const location = useLocation();
  // What the layout above gives its pages (AppLayout: the selling link) passes through unchanged.
  const context = useOutletContext();
  if (loading) return /^\/account(?:\/|$)/.test(location.pathname) ? <SettingsSkeleton /> : <Loading label="Loading your account" />;
  if (error) {
    return (
      <div className="min-h-[calc(100dvh-9rem)] flex flex-col items-center justify-center p-6 text-center">
        <p role="alert">{error}</p>
        <button onClick={retrySession} className="mt-4 text-app-green underline">Try again</button>
      </div>
    );
  }
  if (user) return <Outlet context={context} />;
  // Pressing Sign out on a customer page leaves for the homepage; it shouldn't queue the page up for the next sign-in.
  if (signedOut) return <Navigate to={signedOutPath} replace />;
  // Otherwise the shopper signs in and comes back here (checkout, orders, addresses, account).
  return <Navigate to={signInPath} replace state={{ from: location.pathname + location.search + location.hash }} />;
}
