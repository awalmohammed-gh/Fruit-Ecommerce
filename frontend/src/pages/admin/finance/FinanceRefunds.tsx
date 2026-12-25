/**
 * Refunds (/admin/finance/refunds). Module: admin, finance. Every refund so far, newest first, and recording a new one
 * (RefundDialog.tsx). Props: none. State: the page and the dialog; ?order=NUMBER opens the dialog on that order.
 * API: GET /admin/finance/refunds (finance:read); recording one needs finance:write. A refund can't be changed later.
 * A staff member's refund charged to the seller waits for a second person (security audit GF-05): the Super Admin or
 * another finance administrator approves it or lets GreenFarm pay (POST /refunds/:id/charge/:decision).
 */
import { useState } from "react";
import { CheckIcon } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Undo2Icon } from "lucide-react";
import PageHeader from "../../../components/admin/PageHeader";
import Panel from "../../../components/admin/Panel";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Pagination from "../../../components/admin/Pagination";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { adminCan } from "../../../frontApisRoute/auth";
import { financeApi, type Refund } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { useSubmit } from "../../../hooks/useSubmit";
import { Notice } from "../../../components/admin/States";
import Badge from "../../../components/admin/Badge";
import { date, money } from "../lib/format";
import RefundDialog from "./RefundDialog";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

/** Who carries it, and what happened to a seller charge that needed approval. */
function PaidBy({ refund }: { refund: Refund }) {
  const charge = refund.sellerCharge;
  if (!charge) return <>{refund.paidBy === "seller" ? "The seller" : "GreenFarm"}</>;
  if (charge.state === "waiting") return <Badge tone="warning">Seller, waits for approval</Badge>;
  return <div className={ui.cellStack}><span>{charge.state === "approved" ? "The seller" : "GreenFarm"}</span><span className={ui.cellSecondary}>{charge.state === "approved" ? "Approved" : "Decided"} by {charge.by}</span></div>;
}

/** A seller charge waiting for a second person. The one who recorded the refund sees it but can't decide it. */
function WaitingCharge({ refund, canDecide, onDone }: { refund: Refund; canDecide: boolean; onDone: () => void }) {
  const { busy, error, submit } = useSubmit("Unable to save this decision");
  const decide = (decision: "approve" | "decline") => { void submit(() => financeApi.decideSellerCharge(refund._id, decision), onDone); };
  return (
    <div className={ui.cellStack}>
      <span className={ui.cellPrimary}>#{refund.number}: take {money(refund.sellerCharge!.amount)} from the seller</span>
      <span className={ui.cellSecondary}>Recorded {date(refund.createdAt, true)} by {refund.by}. {refund.reason}</span>
      {error && <Notice tone="error">{error}</Notice>}
      {canDecide ? <div className={styles.actionBarEnd}>
        <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => decide("decline")}>GreenFarm pays instead</button>
        <button type="button" className={`${ui.button} ${ui.primary}`} disabled={busy} onClick={() => decide("approve")}><CheckIcon aria-hidden="true" /> Approve the charge</button>
      </div> : <span className={ui.cellSecondary}>The Super Admin or another finance administrator decides this one.</span>}
    </div>
  );
}

const columns: Column<Refund>[] = [
  { key: "order", header: "Order", primary: true, render: (refund) => <div className={ui.cellStack}><span className={ui.cellPrimary}>#{refund.number}</span><span className={ui.cellSecondary}>{date(refund.createdAt, true)}</span></div> },
  { key: "what", header: "For", render: (refund) => <div className={ui.cellStack}><span>{[...refund.items.map((item) => `${item.quantity} × ${item.name}`), ...(refund.deliveryFee ? ["Delivery fee"] : [])].join(", ")}</span><span className={ui.cellSecondary}>{refund.reason}</span></div> },
  { key: "total", header: "Given back", align: "right", render: (refund) => <strong className={ui.num}>{money(refund.total)}</strong> },
  { key: "paidBy", header: "Paid by", render: (refund) => <PaidBy refund={refund} /> },
  { key: "method", header: "How", render: (refund) => <div className={ui.cellStack}><span>{refund.method === "cash" ? "Cash" : "Mobile money"}</span>{refund.reference && <span className={ui.mono}>{refund.reference}</span>}</div> },
  { key: "by", header: "Recorded by", render: (refund) => <span className={ui.cellSecondary}>{refund.by}</span> },
];

export default function FinanceRefunds() {
  const { admin } = useAdminAuth();
  const canWrite = adminCan(admin, "finance:write");
  const [query, setQuery] = useSearchParams();
  const asked = query.get("order");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(asked !== null);
  const list = useResource(`admin-refunds:${page}`, () => financeApi.refunds(page));
  const close = () => { setOpen(false); if (asked !== null) setQuery({}, { replace: true }); };
  const waiting = list.data?.waiting ?? [];
  const mine = (refund: Refund) => !!admin && admin.email.trim().toLowerCase() === refund.by.trim().toLowerCase();
  return (
    <>
      <PageHeader title="Refunds" description="Money given back to customers after delivery, for goods that were bad, missing or wrong."
        actions={canWrite && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setOpen(true)}><Undo2Icon aria-hidden="true" /> Record a refund</button>} />
      {waiting.length > 0 && <Panel title="Seller charges to approve" description="A staff member recorded these refunds and asked for the seller to pay. Nothing is taken from the seller until someone else approves.">
        <div className={styles.stack16}>
          {waiting.map((refund) => <WaitingCharge key={refund._id} refund={refund} canDecide={canWrite && !mine(refund)} onDone={list.reload} />)}
        </div>
      </Panel>}
      <Panel flush>
        <DataTable label="Refunds" columns={columns} rows={list.data?.refunds ?? null} rowKey={(refund) => refund._id} loading={list.loading} error={list.error} onRetry={list.reload}
          empty={{ icon: Undo2Icon, title: "No refunds yet", text: "An order that isn't delivered yet is cancelled instead, because nothing was paid." }} />
        {list.data && <Pagination page={list.data.pagination.page} totalPages={list.data.pagination.totalPages} total={list.data.pagination.total} pageSize={list.data.pagination.limit} noun="refunds" onChange={setPage} />}
      </Panel>
      {open && canWrite && <RefundDialog number={asked ?? ""} onClose={close} onSaved={() => { close(); setPage(1); list.reload(); }} />}
    </>
  );
}
