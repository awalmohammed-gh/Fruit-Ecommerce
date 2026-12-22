/**
 * GreenFarm Seller Center shell: the layout for everything a prospective or current seller does before entering
 * a business workspace. Module: seller onboarding (Seller Center, Phase A).
 * Routes (App.tsx): /sell (welcome), /sell/terms, /sell/sign-in (seller sign-in), /sell/status and /seller (your
 * businesses and application status). Since the seller onboarding redesign the application itself (/sell/apply)
 * has its own focused shell, layout/SellerOnboardingLayout.tsx. The approved business workspace (/seller/:slug) has its own shell
 * (pages/seller/SellerLayout.tsx) and does not use this one.
 *
 * Deliberately not the store layout: no marketplace navbar, product search, category menu, cart or store footer, so
 * Seller Center feels like its own product. It keeps GreenFarm's logo, colours and fonts.
 * Header: Seller Center branding, "Back to marketplace", and either "Sign in" or the signed-in user's first name
 * with "Your businesses" and "Sign out". Footer: a short line of links back to the marketplace.
 * Hooks: useCustomerAuth (the same customer session the store uses; there is no separate seller account),
 * useNavigate. Child pages render in <Outlet />, inside a Suspense boundary for lazily loaded pages.
 * Reusable: no; it is the shell for the Seller Center routes only.
 * Security: display only. Signing in here is the normal customer sign-in, and every seller action is authorized by
 * the server through the user's vendor membership, never by anything this layout shows or hides.
 */
import { Suspense } from "react";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { ArrowLeftIcon, LogOutIcon } from "lucide-react";
import StoreIcon from "../components/brand/StoreIcon";
import Loading from "../components/card/Loading";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import toast, { errorMessage } from "../components/toast/toast";
import "../pages/sellerCenter/seller-center.css";

export default function SellerCenterLayout() {
  const { user, logout } = useCustomerAuth();
  const navigate = useNavigate();

  /** Signs out of the GreenFarm account (store and Seller Center share it) and returns to the welcome page. */
  async function signOut() {
    try {
      await logout();
      navigate("/sell", { replace: true });
    } catch (failure) {
      toast.error(errorMessage(failure, "We couldn't sign you out. Please try again."));
    }
  }

  return (
    <div className="sc-shell">
      <a href="#sc-main" className="sc-skip">Skip to content</a>
      <header className="sc-header">
        <div className={user ? "sc-header-inner is-signed-in" : "sc-header-inner"}>
          <Link to="/sell" className="sc-brand" aria-label="GreenFarm Seller Center home">
            <StoreIcon size={34} />
            <span className="sc-brand-name">Green<strong>Farm</strong></span>
            <span className="sc-brand-tag">Seller Center</span>
          </Link>
          <nav className="sc-header-nav" aria-label="Seller Center">
            <Link to="/" className="sc-back">
              <ArrowLeftIcon aria-hidden="true" />
              <span className="sc-back-text">Back to marketplace</span>
            </Link>
            {user ? (
              <>
                <Link to="/seller" className="sc-header-link">Your businesses</Link>
                <span className="sc-user" title={user.email}>{user.fullName.split(" ")[0]}</span>
                <button type="button" className="sc-icon-button" onClick={() => void signOut()} aria-label="Sign out">
                  <LogOutIcon aria-hidden="true" />
                </button>
              </>
            ) : (
              <Link to="/sell/sign-in" className="sc-header-button">Sign in</Link>
            )}
          </nav>
        </div>
      </header>
      <main id="sc-main" className="sc-main" tabIndex={-1}>
        <Suspense fallback={<Loading label="Loading" />}>
          <Outlet />
        </Suspense>
      </main>
      <footer className="sc-footer">
        <p>© {new Date().getFullYear()} GreenFarm Seller Center</p>
        <nav aria-label="Seller Center footer">
          <Link to="/">GreenFarm marketplace</Link>
          <Link to="/vendors">Marketplace vendors</Link>
          <Link to="/sell/terms">Seller terms</Link>
          <Link to="/delivery-partner/apply">Become a delivery partner</Link>
        </nav>
      </footer>
    </div>
  );
}
