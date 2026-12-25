/**
 * Transactions: every payment behind GreenFarm's income, newest first, with filters, a search and pages. Module: admin,
 * revenue. The server searches, filters and pages (GET /admin/finance/income/payments), so the count is right whatever
 * is chosen. Props: query (read from the address by IncomeTab), onQuery. State: the payment open in the window.
 */
import { useState } from "react";
import { EyeIcon, ListIcon, ReceiptTextIcon } from "lucide-react";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import { SearchInput, Select } from "../../../components/admin/Filters";
import ui from "../../../components/admin/ui.module.css";
import { financeApi, INCOME_SOURCES, type IncomePayment, type IncomePaymentQuery } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { date, money } from "../lib/format";
import { SOURCE_INFO } from "../lib/incomeSources";
import { PAYMENT_FILTERS, SETTLEMENT_TEXT, STATUS_TEXT } from "../lib/revenuePage";
import OrderPager from "../orders/OrderPager";
import CardHead from "./CardHead";
import PaymentWindow from "./PaymentWindow";
import styles from "./revenue.module.css";

interface TransactionsProps { query: IncomePaymentQuery; onQuery: (change: Record<string, string>) => void }

export default function Transactions({ query, onQuery }: TransactionsProps) {
  const [open, setOpen] = useState<IncomePayment | null>(null);
  const list = useResource(`admin-income-payments:${JSON.stringify(query)}`, () => financeApi.incomePayments(query));
  const narrowed = !!(query.source || query.filter || query.q);
  const columns: Column<IncomePayment>[] = [
    // A brand's payment has a day, not a time.
    { key: "at", header: "Date & Time", render: (row) => date(row.at, row.source !== "brand-adverts") },
    { key: "reference", header: "Reference", primary: true, render: (row) => <strong>#{row.reference}</strong> },
    { key: "source", header: "Source", render: (row) => <span className={styles.badge} data-source={row.source}>{SOURCE_INFO[row.source].short}</span> },
    { key: "detail", header: "Description", render: (row) => row.detail },
    { key: "amount", header: "Amount", align: "right", render: (row) => <strong>{money(row.amount)}</strong> },
    { key: "status", header: "Status", render: (row) => <span className={styles.status} data-status={row.status}>{STATUS_TEXT[row.status]}</span> },
    { key: "settlement", header: "Settlement", render: (row) => <span className={styles.badge} data-settled={SETTLEMENT_TEXT[row.settlement].tone}>{SETTLEMENT_TEXT[row.settlement].label}</span> },
    { key: "action", header: "Action", render: (row) => <button type="button" className={styles.view} aria-label={`View ${row.reference}, ${SOURCE_INFO[row.source].short}`} onClick={() => setOpen(row)}><EyeIcon aria-hidden="true" /> View</button> },
  ];
  return (
    <section id="transactions" className={`${styles.card} ${styles.transactions}`} aria-labelledby="revenue-transactions">
      <CardHead icon={ListIcon} id="revenue-transactions" title="Revenue Transactions" text="All income transactions for GreenFarm's revenue streams.">
        <Select label="Source" value={query.source ?? ""} onChange={(source) => onQuery({ source })} options={[{ value: "", label: "All Sources" }, ...INCOME_SOURCES.map((source) => ({ value: source, label: SOURCE_INFO[source].short }))]} />
        <Select label="Status" value={query.filter ?? ""} onChange={(status) => onQuery({ status })} options={[{ value: "", label: "All Status" }, ...PAYMENT_FILTERS]} />
        <SearchInput label="Search transactions" placeholder="Search by order ID, vendor or amount…" value={query.q ?? ""} onChange={(q) => onQuery({ q })} />
      </CardHead>
      <DataTable label="Revenue transactions" className={styles.table} stack={false} columns={columns} rows={list.data?.payments ?? null} rowKey={(row) => row._id} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={narrowed
          ? { icon: ReceiptTextIcon, title: "No transaction matches", text: "Try another source, status or search.", action: <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => onQuery({ source: "", status: "", q: "" })}>Clear filters</button> }
          : { icon: ReceiptTextIcon, title: "No transactions in this period", text: "Payments appear here once orders are delivered and paid, or a boost or advert is paid for." }} />
      {list.data && <OrderPager pagination={list.data.pagination} noun="transaction" onPage={(page) => onQuery({ page: String(page) })} onRows={(rows) => onQuery({ rows })} />}
      <PaymentWindow payment={open} onClose={() => setOpen(null)} />
    </section>
  );
}
