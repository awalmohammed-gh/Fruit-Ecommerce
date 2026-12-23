/**
 * SignOutEverywhere: signs the delivery partner out on every device, for a lost phone. Module: components/Delivery; on
 * their profile page, under ChangePassword. Also stops notifications on those devices. API: usePartnerAuth (logout(true)).
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePartnerAuth } from "../../context/PartnerAuthContext";
import toast, { errorMessage } from "../toast/toast";
import PortalDialog from "./PortalDialog";

export default function SignOutEverywhere() {
  const { logout } = usePartnerAuth();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    try {
      await logout(true);
      toast.success("You are signed out on every device.");
      navigate("/delivery-partner/login", { replace: true });
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to sign out. Please try again."));
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-app-border/60 shadow-sm p-5 sm:p-6 xl:col-start-2 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 className="text-ui-section text-app-green">Lost your phone?</h2>
        <p className="mt-1 text-ui-body text-app-text-light">Sign out on every phone and computer at once, then sign in again on this one.</p>
      </div>
      <button type="button" onClick={() => setAsking(true)} className="w-full sm:w-auto h-12 px-6 rounded-xl border border-app-border text-ui-button font-semibold text-app-green hover:bg-app-cream">Sign out everywhere</button>
      {asking && <PortalDialog title="Sign out everywhere?" tone="danger" confirmLabel="Sign out" busy={busy} onConfirm={() => void signOut()} onClose={() => setAsking(false)}
        description="You will be signed out on every phone and computer, including this one, and notifications stop there. Your deliveries stay as they are." />}
    </section>
  );
}
