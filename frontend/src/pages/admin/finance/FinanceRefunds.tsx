/**
 * Refunds (/admin/finance/refunds). Module: admin, finance. Every refund so far, newest first, and recording a new one
 * (RefundDialog.tsx). Props: none. State: the page and the dialog; ?order=NUMBER opens the dialog on that order.
 * API: GET /admin/finance/refunds (finance:read); recording one needs finance:write. A refund can't be changed later.
 */
import { useState } from "react";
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
import { date, money } from "../lib/format";
import RefundDialog from "./RefundDialog";
import ui from "../../../components/admin/ui.module.css";

const columns: Column<Refund>[] = [
  { key: "order", header: "Order", primary: true, render: (refund) => <div className={ui.cellStack}><span className={ui.cellPrimary}>#{refund.number}</span><span className={ui.cellSecondary}>{date(refund.createdAt, true)}</span></div> },
  { key: "what", header: "For", render: (refund) => <div className={ui.cellStack}><span>{[...refund.items.map((item) => `${item.quantity} × ${item.name}`), ...(refund.deliveryFee ? ["Delivery fee"] : [])].join(", ")}</span><span className={ui.cellSecondary}>{refund.reason}</span></div> },
  { key: "total", header: "Given back", align: "right", render: (refund) => <strong className={ui.num}>{money(refund.total)}</strong> },
  { key: "paidBy", header: "Paid by", render: (refund) => refund.paidBy === "seller" ? "The seller" : "GreenFarm" },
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
  return (
    <>
      <PageHeader title="Refunds" description="Money given back to customers after delivery, for goods that were bad, missing or wrong."
        actions={canWrite && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setOpen(true)}><Undo2Icon aria-hidden="true" /> Record a refund</button>} />
      <Panel flush>
        <DataTable label="Refunds" columns={columns} rows={list.data?.refunds ?? null} rowKey={(refund) => refund._id} loading={list.loading} error={list.error} onRetry={list.reload}
          empty={{ icon: Undo2Icon, title: "No refunds yet", text: "An order that isn't delivered yet is cancelled instead, because nothing was paid." }} />
        {list.data && <Pagination page={list.data.pagination.page} totalPages={list.data.pagination.totalPages} total={list.data.pagination.total} pageSize={list.data.pagination.limit} noun="refunds" onChange={setPage} />}
      </Panel>
      {open && canWrite && <RefundDialog number={asked ?? ""} onClose={close} onSaved={() => { close(); setPage(1); list.reload(); }} />}
    </>
  );
}
