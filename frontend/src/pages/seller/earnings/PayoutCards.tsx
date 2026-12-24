/**
 * Two small cards beside the seller's figures. Module: pages/seller/earnings. Parent: SellerEarnings.
 * AccountCard: where the money goes, and the button that changes it (the owner only). The number is masked by the server.
 * SummaryCard: what was sent, what is on its way and what is still coming.
 */
import { LandmarkIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import type { PayoutDetails, SellerEarnings } from "../../../frontApisRoute/earnings";
import { money, number, plural } from "../../admin/lib/format";
import { shortName } from "../lib/earnings";
import styles from "./earnings.module.css";

export function AccountCard({ details, isOwner, onEdit }: { details: PayoutDetails | null; isOwner: boolean; onEdit: () => void }) {
  return (
    <Panel className={styles.sideCard} title="Payout account"
      actions={isOwner && <button type="button" className={`${ui.button} ${details ? ui.ghost : ui.primary} ${ui.small}`} onClick={onEdit}>{details ? "Change" : "Add account"}</button>}>
      {details ? <div className={styles.account}>
        <span className={styles.accountTile} aria-hidden="true">{details.method === "bank" ? <LandmarkIcon /> : shortName(details.provider)}</span>
        <p><strong>{details.provider}{details.branch && `, ${details.branch}`}</strong><span>{details.number}</span><span>{details.name}</span></p>
        <Badge tone={details.isNew ? "warning" : "success"}>{details.isNew ? "Safety wait" : "In use"}</Badge>
      </div> : <p className={ui.hint}>{isOwner ? "Add a mobile money number or bank account, so GreenFarm can pay you." : "The owner hasn't added where GreenFarm should send the money yet."}</p>}
    </Panel>
  );
}

export function SummaryCard({ data: { payments, balance, holdDays, withdrawal } }: { data: SellerEarnings }) {
  const coming = balance ? Math.round((balance.waiting.amount + balance.holding.amount) * 100) / 100 : 0;
  return (
    <Panel className={styles.sideCard} title="Payout summary">
      <dl className={styles.summary}>
        <div><dt>Total withdrawn</dt><dd>{money(payments.paid)}</dd></div>
        <div><dt>Pending withdrawals</dt><dd>{money(payments.sending || (withdrawal?.request?.amount ?? 0))}</dd></div>
        <div><dt>Successful withdrawals</dt><dd>{number(payments.paidCount)}</dd></div>
        <div><dt>Failed withdrawals</dt><dd>{number(payments.failedCount)}</dd></div>
        {balance && <div><dt>Coming next <small>Ready {plural(holdDays, "day")} after the customer paid</small></dt><dd>{money(coming)}</dd></div>}
      </dl>
      {payments.failedCount > 0 && <p className={ui.hint}>Money from a failed withdrawal stays yours and can be sent again.</p>}
    </Panel>
  );
}
