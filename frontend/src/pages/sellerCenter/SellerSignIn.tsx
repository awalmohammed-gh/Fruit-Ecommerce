/**
 * Seller Center sign-in (/sell/sign-in, and /sell/sign-in?mode=signup to start on "create account").
 * Module: seller onboarding (Seller Center, Phase A). Rendered inside layout/SellerCenterLayout.tsx.
 * Reuses the store's own sign-in and sign-up form (components/auth/CustomerAuthForm, with the emailed code for new
 * accounts), so there is one GreenFarm account for shopping and selling and no second sign-in system.
 * After signing in it goes back to the Seller Center page that sent the visitor here (router state `from`, checked
 * by customerDestination and limited to Seller Center pages and /promote), or to /seller (your businesses).
 * A visitor who is already signed in is sent straight on. Loading: the session check shows a spinner.
 * Reusable: no. Security: authentication is the normal customer session; seller access is still decided by the
 * server from the user's vendor membership.
 */
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import CustomerAuthForm from "../../components/auth/CustomerAuthForm";
import Loading from "../../components/card/Loading";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { customerDestination } from "../../utils/customerRedirect";

/** Only Seller Center pages and the advertising plans are valid destinations from here; anything else falls back to /seller. */
function sellerDestination(requested: unknown) {
  const destination = customerDestination(requested);
  return destination && /^\/(?:sell|seller|promote)(?:[/?#]|$)/.test(destination) ? destination : "/seller";
}

export default function SellerSignIn() {
  const [params] = useSearchParams();
  const { user, loading } = useCustomerAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const destination = sellerDestination(location.state?.from);

  if (loading) return <Loading label="Checking your session" />;
  if (user) return <Navigate to={destination} replace />;

  return (
    <div className="sc-auth">
      <div className="sc-auth-intro">
        <p className="sc-kicker">Seller Center</p>
        <p className="sc-auth-text">
          Sellers and shoppers use the same GreenFarm account. Sign in with the account you use for your business,
          or create one to apply.
        </p>
      </div>
      <div className="sc-auth-card">
        <CustomerAuthForm
          initialMode={params.get("mode") === "signup" ? "signup" : "login"}
          onSuccess={() => navigate(destination, { replace: true })}
        />
      </div>
    </div>
  );
}
