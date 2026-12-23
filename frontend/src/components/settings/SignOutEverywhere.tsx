/**
 * SignOutEverywhere: signs the shopper out on every device, for a lost phone or a shared computer. Module:
 * components/settings; under the password form in SecuritySettings. Also stops notifications on those devices.
 * API: through useCustomerAuth (logout(true)); the account pages then leave for the homepage by themselves.
 */
import { useState } from 'react';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import ConfirmDialog from '../common/ConfirmDialog';
import toast, { errorMessage } from '../toast/toast';
import s from './settings.module.css';

export default function SignOutEverywhere() {
  const { logout } = useCustomerAuth();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    try { await logout(true); toast.success('You are signed out on every device.'); }
    catch (failure) { toast.error(errorMessage(failure, 'Unable to sign out. Please try again.')); }
    finally { setBusy(false); setAsking(false); }
  };
  return <div className={s.actions}>
    <p className={s.hint}>Lost your phone, or signed in on someone else's computer?</p>
    <button type="button" className={s.button} onClick={() => setAsking(true)}>Sign out everywhere</button>
    <ConfirmDialog open={asking} title="Sign out everywhere?" confirmLabel="Sign out everywhere" busyLabel="Signing out…" busy={busy}
      message="You will be signed out on every phone and computer, including this one, and notifications stop there. Your basket and orders stay in your account."
      onConfirm={() => void signOut()} onClose={() => setAsking(false)} />
  </div>;
}
