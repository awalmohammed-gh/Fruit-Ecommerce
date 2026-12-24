/**
 * "Earnings by order": every paid order with the total, GreenFarm's fee, what is left and where the money is.
 * Module: pages/seller/earnings. Parent: SellerEarnings.
 * Props: slug, open (GreenFarm pays through the page, so there are states to filter by), orderPath (an order's address,
 * or null when the member may not open orders), corrections (refunds and corrections not settled yet, under the table).
 * State: the two filters and the page. API: GET /vendors/:slug/earnings/orders, also for the download, 100 at a time.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { DownloadIcon, EyeIcon, ReceiptTextIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import { Select } from "../../../components/admin/Filters";
import Pagination from "../../../components/admin/Pagination";
import Panel from "../../../components/admin/Panel";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { earningsApi, type EarningsOrder, type SellerEarnings } from "../../../frontApisRoute/earnings";
import { useResource } from "../../../hooks/useResource";
import { useSubmit } from "../../../hooks/useSubmit";
import { downloadCsv } from "../../admin/lib/csv";
import { date, money, plural, time } from "../../admin/lib/format";
import pages from "../../admin/pages.module.css";
import { methodLabel, SHEET_HEADER, sheetRows, STATE, stateLabel } from "../lib/earnings";
import styles from "./earnings.module.css";

const PERIODS = [{ value: "", label: "All orders" }, { value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }];
const STATES = [{ value: "", label: "All statuses" }, ...Object.entries(STATE).map(([value, { label }]) => ({ value, label }))];

interface OrderEarningsProps { slug: string; open: boolean; orderPath: ((id: string) => string) | null; corrections: SellerEarnings["corrections"] }

export default function OrderEarnings({ slug, open, orderPath, corrections }: OrderEarningsProps) {
  const [filter, setFilter] = useState({ days: "", state: "" });
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useResource(`seller-earnings-orders:${slug}:${JSON.stringify(filter)}:${page}`, () => earningsApi.orders(slug, filter, page, 10), slug);
  const saving = useSubmit("Unable to download your orders");
  const choose = (next: Partial<typeof filter>) => { setFilter({ ...filter, ...next }); setPage(1); };
  const download = () => saving.submit(async () => {
    const rows: EarningsOrder[] = [];
    for (let at = 1, last = 1; at <= last; at += 1) {
      const found = await earningsApi.orders(slug, filter, at, 100);
      rows.push(...found.orders);
      last = found.pages;
    }
    return { message: `${plural(rows.length, "order")} downloaded`, rows };
  }, ({ rows }) => downloadCsv(`${slug}-earnings`, SHEET_HEADER, sheetRows(rows)));

  // On tablets the columns marked optional are left out; the order number is a link too.
  const columns: Column<EarningsOrder>[] = [
    { key: "order", header: "Order ID", primary: true, render: (order) => orderPath ? <Link className={pages.linkCell} to={orderPath(order._id)}>#{order.number}</Link> : <span className={ui.cellPrimary}>#{order.number}</span> },
    { key: "date", header: "Date", render: (order) => <div className={`${ui.cellStack} ${ui.num}`}><span>{date(order.at)}</span><span className={ui.cellSecondary}>{time(order.at)}</span></div> },
    { key: "sales", header: "Total sales", align: "right", render: (order) => <span className={ui.num}>{money(order.sales)}</span> },
    { key: "commission", header: "GreenFarm fee", align: "right", render: (order) => <span className={ui.num}>{money(order.commission)}</span> },
    { key: "receive", header: "Net earnings", align: "right", render: (order) => <strong className={`${ui.num} ${styles.net}`}>{money(order.receive)}</strong> },
    { key: "payment", header: "Payment", optional: true, render: (order) => <div className={`${ui.cellStack} ${styles.oneLine}`}><span>Paid</span><span className={ui.cellSecondary}>{methodLabel(order.method)}</span></div> },
    { key: "state", header: "Payout status", render: (order) => <Badge tone={order.state ? STATE[order.state].tone : "warning"}>{stateLabel(order.state)}</Badge> },
    ...(orderPath ? [{ key: "view", header: "", align: "right" as const, optional: true, render: (order: EarningsOrder) => <Link className={`${ui.button} ${ui.secondary} ${ui.small}`} to={orderPath(order._id)} aria-label={`View order ${order.number}`}><EyeIcon aria-hidden="true" /> View</Link> }] : []),
  ];
  return (
    <Panel flush className={styles.roomyHead} title="Earnings by order" description="Delivered and paid orders. The delivery fee and tax aren't part of your money, so they aren't counted here."
      actions={<div className={styles.tools}>
        <Select label="Which orders" value={filter.days} onChange={(days) => choose({ days })} options={PERIODS} />
        {open && <Select label="Payout status" value={filter.state} onChange={(state) => choose({ state })} options={STATES} />}
        <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={saving.busy || !data?.total} onClick={() => void download()}><DownloadIcon aria-hidden="true" /> {saving.busy ? "Preparing…" : "Download"}</button>
      </div>}>
      {saving.error && <div className={styles.toolsError}><Notice tone="error">{saving.error}</Notice></div>}
      <DataTable label="Earnings by order" columns={columns} rows={data?.orders ?? null} rowKey={(order) => order._id} loading={loading} error={error} onRetry={reload}
        empty={filter.days || filter.state ? { icon: ReceiptTextIcon, title: "No orders here", text: "Choose another period or status." } : { icon: ReceiptTextIcon, title: "Nothing here yet", text: "An order appears here once it is delivered and paid." }} />
      {data && <Pagination page={data.page} totalPages={data.pages} total={data.total} pageSize={data.size} noun="orders" onChange={setPage} />}
      {corrections.length > 0 && <div className={styles.corrections}>
        <h3>Refunds and corrections not settled yet</h3>
        <dl className={pages.totals}>{corrections.map((entry) => <div key={entry._id}><dt>{entry.note} ({date(entry.createdAt)})</dt><dd>{entry.amount < 0 ? `−${money(-entry.amount)}` : `+${money(entry.amount)}`}</dd></div>)}</dl>
      </div>}
    </Panel>
  );
}
