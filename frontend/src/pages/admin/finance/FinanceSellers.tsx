/**
 * Pay sellers (/admin/finance/sellers). Module: admin, finance.
 * Every seller with money to settle: late ones first, then those who asked for their money, then the one to pay soonest ("Pay by" follows the seller agreement), and behind a second tab every payment so far.
 * Props: none. State: the tab (kept in the address) and the page. API: GET /admin/finance/sellers and /payouts
 * (finance:read). One seller's money and paying them is FinanceSeller.tsx.
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BanknoteIcon, ClockIcon, HandCoinsIcon, SendIcon } from "lucide-react";
import PageHeader from "../../../components/admin/PageHeader";
import Panel from "../../../components/admin/Panel";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Badge from "../../../components/admin/Badge";
import Pagination from "../../../components/admin/Pagination";
import StatCard from "../../../components/admin/StatCard";
import { Tabs } from "../../../components/admin/Filters";
import { Notice } from "../../../components/admin/States";
import { financeApi, type SellerRow } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { date, money, plural } from "../lib/format";
import { payoutColumns } from "./payouts";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

const columns: Column<SellerRow>[] = [
  { key: "seller", header: "Seller", primary: true, render: (seller) => <div className={ui.cellStack}><Link className={styles.linkCell} to={`/admin/finance/sellers/${seller._id}`}>{seller.name}</Link>
    {(seller.status !== "approved" || !seller.hasDetails || seller.askedAt) && <span className={styles.badgeRow}>{seller.askedAt && <Badge tone="info">Asked for their money</Badge>}{seller.status !== "approved" && <Badge tone="warning">Suspended</Badge>}{!seller.hasDetails && <Badge tone="neutral">No account to pay yet</Badge>}</span>}</div> },
  { key: "ready", header: "Can be paid", align: "right", render: (seller) => <strong className={ui.num}>{money(seller.balance.available)}</strong> },
  { key: "payBy", header: "Pay by", render: (seller) => !seller.balance.payBy ? <span className={ui.cellSecondary}>–</span> : seller.balance.late ? <Badge tone="danger">Late: {date(seller.balance.payBy)}</Badge> : <span className={ui.num}>{date(seller.balance.payBy)}</span> },
  { key: "holding", header: "Waiting days", align: "right", render: (seller) => <span className={ui.num}>{money(seller.balance.holding.amount)}</span> },
  { key: "waiting", header: "Not with GreenFarm yet", align: "right", render: (seller) => <span className={ui.num}>{money(seller.balance.waiting.amount)}</span> },
  { key: "sending", header: "Being sent", align: "right", render: (seller) => seller.sending ? <Badge tone="info">{money(seller.sending)}</Badge> : <span className={ui.cellSecondary}>–</span> },
  { key: "actions", header: "", align: "right", render: (seller) => <Link className={`${ui.button} ${ui.secondary} ${ui.small}`} to={`/admin/finance/sellers/${seller._id}`} aria-label={`Open the money of ${seller.name}`}>Open</Link> },
];

function Payments() {
  const [page, setPage] = useState(1);
  const list = useResource(`admin-payouts:${page}`, () => financeApi.payouts(page));
  return (
    <>
      <DataTable label="Payments to sellers" columns={payoutColumns(true)} rows={list.data?.payouts ?? null} rowKey={(payout) => payout._id} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={{ icon: HandCoinsIcon, title: "No payments yet", text: "When you pay a seller, it is kept here." }} />
      {list.data && <Pagination page={list.data.pagination.page} totalPages={list.data.pagination.totalPages} total={list.data.pagination.total} pageSize={list.data.pagination.limit} noun="payments" onChange={setPage} />}
    </>
  );
}

export default function FinanceSellers() {
  const [query, setQuery] = useSearchParams();
  const tab = query.get("tab") === "payments" ? "payments" : "sellers";
  const { data, error, loading, reload } = useResource("admin-finance-sellers", financeApi.sellers);
  const late = data?.sellers.filter((seller) => seller.balance.late).length ?? 0;
  const sum = (pick: (seller: SellerRow) => number) => data ? money(Math.round(data.sellers.reduce((total, seller) => total + pick(seller), 0) * 100) / 100) : "–";
  return (
    <>
      <PageHeader title="Pay sellers" description="What each seller is owed for goods that were delivered and paid, after GreenFarm's percentage." />
      {data && !data.payoutsOpen && <Notice tone="info">Paying sellers is closed, so this is for information only. <Link className={styles.textLink} to="/admin/finance/settings">Tax & money settings</Link></Notice>}
      {late > 0 && <Notice>{plural(late, "seller")} should have been paid already. The seller agreement promises the money within {data!.paymentDays} days after it is ready.</Notice>}
      <section className={ui.statGrid} aria-label="Sellers' money">
        <StatCard label="Can be paid" icon={HandCoinsIcon} value={sum((seller) => Math.max(0, seller.balance.available))} note={data ? `${plural(data.sellers.filter((seller) => seller.balance.available > 0).length, "seller")}` : undefined} />
        <StatCard label="In the waiting days" icon={ClockIcon} value={sum((seller) => seller.balance.holding.amount)} note={data ? `${plural(data.holdDays, "day")} after the customer paid` : undefined} />
        <StatCard label="Not with GreenFarm yet" icon={BanknoteIcon} tone="warning" value={sum((seller) => seller.balance.waiting.amount)} note="Cash with riders, mobile money to check" />
        <StatCard label="Being sent" icon={SendIcon} value={sum((seller) => seller.sending)} note="Started, not recorded as paid" />
      </section>
      <Panel flush>
        <Tabs label="Sellers' money" value={tab} onChange={(next) => setQuery(next === "sellers" ? {} : { tab: next }, { replace: true })} tabs={[{ value: "sellers", label: "Sellers", ...(data && { count: data.sellers.length }) }, { value: "payments", label: "Payments" }]} />
        {tab === "payments" ? <Payments /> : <DataTable label="Sellers" columns={columns} rows={data?.sellers ?? null} rowKey={(seller) => seller._id} loading={loading} error={error} onRetry={reload}
          empty={{ icon: HandCoinsIcon, title: "Nothing to settle", text: "A seller appears here after their first order is delivered and paid." }} />}
      </Panel>
    </>
  );
}
