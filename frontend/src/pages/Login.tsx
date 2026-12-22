/**
 * Login (/login): customer sign-in and sign-up (feature: authentication), CustomerAuthForm in the AuthPageShell.
 * Module: pages. A signed-in shopper is sent on; after signing in, shoppers go back to the page that sent them here
 * (e.g. checkout). The admin signs in elsewhere, at a secret address (routes/AdminEntry.tsx).
 */
import { useState } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2Icon } from "lucide-react";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import Loading from "../components/card/Loading";
import AuthPageShell from "../components/auth/AuthPageShell";
import CustomerAuthForm from "../components/auth/CustomerAuthForm";
import { signInPicture, signUpPicture } from "../assets/illustrations";
import { CUSTOMER_HOME, customerDestination } from "../utils/customerRedirect";

const Login = () => {
  const [searchParams] = useSearchParams();
  const { user, loading: sessionLoading } = useCustomerAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Customer sign-in only (the admin signs in at a secret address, see routes/AdminEntry). Customers go back to the page that sent them here,
  // e.g. checkout. The page is kept in router state, which also survives a refresh of this page.
  const destination = customerDestination(location.state?.from) ?? CUSTOMER_HOME;
  // The panel and its drawing follow the form when the shopper switches between signing in and signing up.
  const [mode, setMode] = useState<"login" | "signup">(searchParams.get("mode") === "signup" ? "signup" : "login");
  const signingUp = mode === "signup";
  // Set by the reset password page after a new password was saved.
  const passwordReset = location.state?.passwordReset === true;

  if (sessionLoading) return <Loading fullScreen label="Checking your session" />;
  if (user) return <Navigate to={destination} replace />;

  return (
    <AuthPageShell
      panelTitle={<>{signingUp ? "Join" : "Welcome back to"} <span className="text-green-700">GreenFarm</span></>}
      panelText={signingUp ? "Create a free account to order fresh food, save favourites and follow your deliveries."
        : "Log in to manage your orders, wishlist, and account settings."}
      picture={signingUp ? signUpPicture : signInPicture}
      compactPicture
    >
      <CustomerAuthForm
        initialMode={mode}
        onModeChange={setMode}
        notice={passwordReset && (
          <p role="status" className="mb-6 flex items-start gap-2 rounded-xl bg-green-50 p-3 text-ui-body text-green-800">
            <CheckCircle2Icon className="size-5 shrink-0" aria-hidden="true" />
            Your password has been reset. Sign in with your new password.
          </p>
        )}
        onSuccess={() => navigate(destination, { replace: true })}
      />
    </AuthPageShell>
  );
};

export default Login;
