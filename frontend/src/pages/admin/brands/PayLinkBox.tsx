/**
 * PayLinkBox: a brand's private payment link after approving or sending it again: whether it was emailed, and a button
 * to copy it for a message or a call. Module: pages/admin/brands. Used by ApproveDialog and CampaignDialog.
 * Whoever has the link can see and pay for that one advert, nothing else.
 */
import { CopyIcon } from "lucide-react";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import toast from "../../../components/toast/toast";
import styles from "./brands.module.css";

export default function PayLinkBox({ link, emailed, email }: { link: string | null; emailed: boolean; email?: string | undefined }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(link!); toast.success("Payment link copied"); }
    catch { toast.error("Couldn't copy. Select the link and copy it yourself."); }
  };
  if (!link) return <Notice tone="error">The payment link can't be made: the site's public address isn't set up. Finance can still confirm a payment by hand.</Notice>;
  return (
    <>
      <Notice tone={emailed ? "info" : "warning"}>{emailed ? `We are emailing the payment link to ${email || "the brand"}. You can also send it yourself.` : "Email isn't set up, so send this link to the brand yourself."}</Notice>
      <div className={styles.payLink}>
        <input className={ui.input} readOnly value={link} aria-label="Payment link" onFocus={(event) => event.target.select()} />
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => { void copy(); }}><CopyIcon aria-hidden="true" /> Copy</button>
      </div>
    </>
  );
}
