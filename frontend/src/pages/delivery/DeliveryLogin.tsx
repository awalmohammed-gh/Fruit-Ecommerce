/**
 * DeliveryLogin (/delivery-partner/login): delivery partner sign-in (feature: authentication). Module: pages/delivery.
 * Checks delivery partner accounts only; customer accounts can't sign in here. Links to a forgotten password, applying
 * and checking an application. API: through usePartnerAuth (sets the HTTP-only deliveryPartnerToken cookie).
 */
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { LoaderCircleIcon } from "lucide-react";
import StoreIcon from "../../components/brand/StoreIcon";
import { usePartnerAuth } from "../../context/PartnerAuthContext";
// WebP copies of delivery-login.jpg (3000px, 333 KB); the original stays in src/assets.
import illustration960 from "../../assets/optimized/delivery-login-960.webp";
import illustration1440 from "../../assets/optimized/delivery-login-1440.webp";
import illustration1920 from "../../assets/optimized/delivery-login-1920.webp";
import { inputClass } from "../../components/Delivery/ApplicationForm";
import PasswordInput from "../../components/Delivery/PasswordInput";
import { errorMessage } from "../../components/toast/toast";

// Delivery partner sign-in. Checks DeliveryPartner accounts only; customer accounts can't sign in here.
export default function DeliveryLogin() {
  const navigate = useNavigate();
  const { partner, login } = usePartnerAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      await login(email.trim(), password);
      navigate("/delivery-partner/dashboard", { replace: true });
    } catch (failure) {
      setError(errorMessage(failure, "Unable to sign in"));
      setLoading(false);
    }
  };

  if (partner) return <Navigate to="/delivery-partner/dashboard" replace />;

  return (
    <div className="min-h-dvh flex">
      {/* Illustration side: the whole picture sits at the bottom; the space above is the same sky colour and holds the heading. */}
      <div className="hidden lg:flex lg:w-1/2 flex-col bg-[#a0e3eb] overflow-hidden">
        {/* Lazy: the panel is hidden below the lg breakpoint, where the picture is then never downloaded. */}
        <img src={illustration960} srcSet={`${illustration960} 960w, ${illustration1440} 1440w, ${illustration1920} 1920w`} sizes="50vw"
          width={1920} height={1280} loading="lazy" decoding="async"
          alt="A GreenFarm delivery van, a courier with parcels and a rider on a scooter in the city" className="order-last w-full h-auto [clip-path:inset(4px_0_0_0)]" />
        <div className="flex-1 flex flex-col justify-center text-center px-12 py-10">
          <h2 className="text-ui-section text-app-green mb-3">Delivery Partner Dashboard</h2>
          <p className="text-app-green/75 font-serif text-ui-body max-w-sm mx-auto">Your assigned deliveries, one tap at a time.</p>
        </div>
      </div>

      <div className="flex-1 flex-center px-4 py-12 bg-app-cream">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <Link to="/" className="inline-flex items-center gap-2 mb-4">
              <StoreIcon size={36} />
              <span className="text-ui-card font-semibold text-app-green">GreenFarm</span>
            </Link>
            <h1 className="text-ui-page text-app-green mb-2">Delivery partner sign in</h1>
            <p className="text-ui-body text-app-text-light">This is separate from a GreenFarm shopping account.</p>
          </div>

          <form onSubmit={submit} className="bg-white rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm">
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-ui-body text-red-700">{error}</p>}
            <label className="block text-ui-label font-medium text-app-green">Email
              <input type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className={`${inputClass} mt-1.5`} placeholder="you@example.com" />
            </label>
            <PasswordInput id="partner-password" label="Password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="••••••••" disabled={loading} />
            <button type="submit" disabled={loading} className="w-full h-12 bg-app-green text-white font-semibold rounded-xl hover:bg-app-green-light disabled:opacity-60 flex-center gap-2">
              {loading && <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />} {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>

          <div className="mt-6 space-y-2 text-center text-ui-body text-app-text-light">
            <p>Forgot your password? <Link to="/delivery-partner/forgot-password" state={{ email: email.trim() }} className="font-semibold text-app-green hover:underline">Reset it</Link></p>
            <p>Approved but haven't set a password? <Link to="/delivery-partner/status" className="font-semibold text-app-green hover:underline">Activate your account</Link></p>
            <p>Not a partner yet? <Link to="/delivery-partner/apply" className="font-semibold text-app-green hover:underline">Become a delivery partner</Link></p>
          </div>
        </div>
      </div>
    </div>
  );
}
