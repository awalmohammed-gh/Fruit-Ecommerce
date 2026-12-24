/**
 * SignOutEverywhere: signs the rider out on every device, for a lost phone. Module: pages/delivery/profile; a row of
 * DeliveryProfile's "Sign-in and security" card. Also stops notifications on those devices. API: usePartnerAuth (logout(true)).
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePartnerAuth } from "../../../context/PartnerAuthContext";
import toast, { errorMessage } from "../../../components/toast/toast";
import PortalDialog from "../../../components/Delivery/PortalDialog";
import styles from "../DeliveryProfile.module.css";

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
    <div className={styles.row}>
      <div><h3>Lost your phone?</h3><p>Sign out on every phone and computer at once, then sign in again on this one.</p></div>
      <button type="button" onClick={() => setAsking(true)} className={styles.quietButton}>Sign out everywhere</button>
      {asking && <PortalDialog title="Sign out everywhere?" tone="danger" confirmLabel="Sign out" busy={busy} onConfirm={() => void signOut()} onClose={() => setAsking(false)}
        description="You will be signed out on every phone and computer, including this one, and notifications stop there. Your deliveries stay as they are." />}
    </div>
  );
}
