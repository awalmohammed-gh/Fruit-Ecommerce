/**
 * The delivery partner application environment (2026-12-22). Module: layout.
 * Routes (App.tsx): /delivery-partner/apply (pages/delivery/DeliveryApply.tsx, the application form) and
 * /delivery-partner/status (pages/delivery/DeliveryStatus.tsx, checking an application and activating the account).
 *
 * Delivery partners are not shoppers, so these pages sit outside the customer store: no store header, search,
 * category row, basket, footer or phone bottom bar, only what the applicant has to fill in. The header has the
 * GreenFarm logo (back to the store), the words "Delivery partner application", "Sign in" for partners who already
 * have an account (/delivery-partner/login) and "Exit" back to the store.
 * It uses the seller application's header styles (pages/sellerCenter/seller-center.css and onboarding.css, the ob-
 * and sc- classes), so both applications look alike.
 * Child pages render in <Outlet /> inside a Suspense boundary. Reusable: no. Security: display only; the pages call
 * the public delivery partner application API, which checks everything on the server.
 */
import { Suspense } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { LogInIcon } from "lucide-react";
import StoreIcon from "../components/brand/StoreIcon";
import Loading from "../components/card/Loading";
import "../pages/sellerCenter/seller-center.css";
import "../pages/sellerCenter/onboarding.css";

export default function DeliveryOnboardingLayout() {
  const { pathname } = useLocation();
  const tag = pathname.replace(/\/+$/, "").endsWith("/status") ? "Application status" : "Delivery partner application";
  return (
    <div className="sc-shell ob-shell">
      <a href="#ob-main" className="sc-skip">Skip to content</a>
      <header className="ob-header">
        <div className="ob-header-inner">
          <Link to="/" className="ob-brand" aria-label="GreenFarm store">
            <StoreIcon size={32} />
            <span className="ob-brand-name">Green<strong>Farm</strong></span>
            <span className="ob-brand-divider" aria-hidden="true" />
            <span className="ob-brand-tag">{tag}</span>
          </Link>
          <div className="ob-header-actions">
            <Link to="/delivery-partner/login" className="ob-header-button" aria-label="Sign in as a delivery partner"><LogInIcon aria-hidden="true" /> <span>Sign in</span></Link>
            <Link to="/" className="ob-header-button ob-exit">Exit</Link>
          </div>
        </div>
      </header>
      <main id="ob-main" className="ob-main" tabIndex={-1}>
        <Suspense fallback={<Loading label="Loading" />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
