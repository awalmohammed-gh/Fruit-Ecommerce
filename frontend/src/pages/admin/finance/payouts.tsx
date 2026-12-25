/** The columns of a list of payments to sellers. Module: admin, finance. Used by FinanceSellers (with the seller) and FinanceSeller. */
import { Link } from "react-router-dom";
import Badge from "../../../components/admin/Badge";
import type { Column } from "../../../components/admin/DataTable";
import type { Payout } from "../../../frontApisRoute/finance";
import { date, money, plural } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

const STATUS = { sending: { tone: "info", label: "Being sent" }, paid: { tone: "success", label: "Paid" }, cancelled: { tone: "neutral", label: "Cancelled" } } as const;

export const payoutColumns = (withSeller: boolean): Column<Payout>[] => [
  { key: "date", header: withSeller ? "Seller" : "Payment", primary: true, render: (payout) => <div className={ui.cellStack}>
    {withSeller ? payout.seller ? <Link className={styles.linkCell} to={`/admin/finance/sellers/${payout.seller._id}`}>{payout.seller.name}</Link> : <span className={ui.cellPrimary}>Unknown seller</span> : <span className={ui.cellPrimary}>{plural(payout.orders.length, "order")}</span>}
    <span className={ui.cellSecondary}>{date(payout.finishedAt ?? payout.createdAt, true)}</span></div> },
  { key: "amount", header: "Amount", align: "right", render: (payout) => <strong className={ui.num}>{money(payout.amount)}</strong> },
  { key: "status", header: "Status", render: (payout) => payout.waitsForApproval ? <Badge tone="warning">Waits for approval</Badge> : <Badge tone={STATUS[payout.status].tone}>{STATUS[payout.status].label}</Badge> },
  { key: "to", header: "Sent to", render: (payout) => <div className={ui.cellStack}><span>{payout.to.provider} {payout.to.number}</span><span className={ui.cellSecondary}>{payout.to.name}</span></div> },
  { key: "reference", header: "Reference", render: (payout) => payout.status === "cancelled" ? <span className={ui.cellSecondary}>{payout.cancelReason}</span> : payout.reference ? <span className={ui.mono}>{payout.reference}</span> : <span className={ui.cellSecondary}>–</span> },
  { key: "by", header: "By", render: (payout) => <span className={ui.cellSecondary}>{payout.via === "paystack" ? `${payout.startedBy}, with Paystack` : payout.finishedBy ?? payout.startedBy}{payout.approvedBy && `, approved by ${payout.approvedBy}`}</span> },
];
