/**
 * PayLinkBox: a brand's private payment link after approving or sending it again: whether it was emailed, and a button
 * to copy it for a message or a call. Module: pages/admin/brands. Used by ApproveDialog and CampaignDialog.
 * Whoever has the link can see and pay for that one advert, nothing else.
 */
import { Notice } from "../../../components/admin/States";
import CopyLink from "./CopyLink";

export default function PayLinkBox({ link, emailed, email }: { link: string | null; emailed: boolean; email?: string | undefined }) {
  if (!link) return <Notice tone="error">The payment link can't be made: the site's public address isn't set up. Finance can still confirm a payment by hand.</Notice>;
  return (
    <>
      <Notice tone={emailed ? "info" : "warning"}>{emailed ? `We are emailing the payment link to ${email || "the brand"}. You can also send it yourself.` : "Email isn't set up, so send this link to the brand yourself."}</Notice>
      <CopyLink link={link} name="Payment link" />
    </>
  );
}
