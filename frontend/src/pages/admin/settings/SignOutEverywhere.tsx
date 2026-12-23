/**
 * SignOutEverywhere: signs the operator out on every device. Module: pages/admin/settings; the last part of Settings →
 * Security. Also stops notifications on those devices. API: useAdminAuth (logout(true)).
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogOutIcon } from "lucide-react";
import { ConfirmDialog } from "../../../components/admin/Modal";
import Panel from "../../../components/admin/Panel";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

export default function SignOutEverywhere() {
  const { logout } = useAdminAuth();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    try {
      await logout(true);
      toast.success("You are signed out on every device.");
      // The store, not the sign-in: its address is secret (ADMIN_LOGIN_PATH).
      navigate("/", { replace: true });
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to sign out. Please try again."));
      setBusy(false);
      setAsking(false);
    }
  };

  return <Panel icon={LogOutIcon} title="Sign out everywhere" description="For a lost phone, or a computer you forgot to sign out of.">
    <p className={ui.hint}>Signs your own account out on every phone and computer, including this one, and stops notifications there. If somebody may know your password, change it first.</p>
    <div className={s.personalActions}><button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setAsking(true)}>
      <LogOutIcon aria-hidden="true" /> Sign out everywhere
    </button></div>
    <ConfirmDialog open={asking} title="Sign out everywhere?" confirmLabel="Sign out everywhere" busy={busy} onConfirm={() => void signOut()} onClose={() => setAsking(false)}
      message="You will need your management sign-in address, your password, and your phone code if you use one, to come back in." />
  </Panel>;
}
