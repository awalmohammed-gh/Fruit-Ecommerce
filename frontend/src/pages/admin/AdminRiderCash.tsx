/**
 * Rider cash and mobile money (/admin/delivery/cash, under Finance in the menu). Module: admin, finance.
 * Five parts behind tabs: the cash each rider still holds and handing it in; mobile money to check against GreenFarm's
 * statement; past hand-ins; cash missing from them (components/MissingCash.tsx); and the settings (GreenFarm's number and the cash limit).
 *
 * Props: none. State: the tab (kept in the address, so a link or a reload opens the same one), pages and dialogs.
 * Hooks: useResource, useAdminAuth (whether this person may change things; the server checks again: cash and mobile money need finance:write; GreenFarm's number and the limit, only the Super Admin).
 * API: frontApisRoute/riderPayments.ts. Loading, error with Retry and empty states come from DataTable.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BanknoteIcon, CheckIcon, HandCoinsIcon, HistoryIcon, SmartphoneIcon, TriangleAlertIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Badge from "../../components/admin/Badge";
import Pagination from "../../components/admin/Pagination";
import StatCard from "../../components/admin/StatCard";
import { Notice } from "../../components/admin/States";
import { Segmented, Tabs, Toolbar } from "../../components/admin/Filters";
import toast, { errorMessage } from "../../components/toast/toast";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { riderPaymentsApi, type HandIn, type MomoPayment, type MomoState, type RiderCash } from "../../frontApisRoute/riderPayments";
import { useResource } from "../../hooks/useResource";
import { adminLive, ORDER_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { CheckPaymentDialog, HandInDialog } from "./components/RiderCashDialogs";
import MissingCash from "./components/MissingCash";
import RiderPaymentSettingsPanel from "./components/RiderPaymentSettingsPanel";
import { date, money, number, plural } from "./lib/format";
import ui from "../../components/admin/ui.module.css";

const TABS = ["riders", "mobile-money", "hand-ins", "missing", "settings"] as const;
type Tab = typeof TABS[number];
const small = `${ui.button} ${ui.small}`;
const Stack = ({ top, bottom }: { top: string; bottom: string }) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{top}</span><span className={ui.cellSecondary}>{bottom}</span></div>;

export default function AdminRiderCash() {
  const { admin } = useAdminAuth();
  const canWrite = adminCan(admin, "finance:write"), superAdmin = admin?.platformRole === "super-admin";
  const [query, setQuery] = useSearchParams();
  const tab = TABS.find((key) => key === query.get("tab")) ?? "riders";
  const setTab = (next: Tab) => setQuery(next === "riders" ? {} : { tab: next }, { replace: true });
  const cash = useResource("admin-rider-cash", riderPaymentsApi.cash);
  // Cash collected at the door, mobile money recorded by riders and hand-ins all change orders: show them within seconds.
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES) ? adminLive(admin?._id) : null, "orders", cash.reload);
  const [counting, setCounting] = useState<RiderCash | null>(null);
  const data = cash.data;
  const limit = data?.settings.cashLimit ?? Infinity;

  const columns: Column<RiderCash>[] = [
    { key: "rider", header: "Rider", primary: true, render: (rider) => <Stack top={rider.fullName} bottom={rider.phone} /> },
    { key: "orders", header: "Orders", align: "right", render: (rider) => <span className={ui.num}>{number(rider.orders)}</span> },
    { key: "since", header: "Since", render: (rider) => date(rider.since, true) },
    { key: "amount", header: "Cash held", align: "right", render: (rider) => <div className={ui.cellStack}><strong className={ui.num}>{money(rider.amount)}</strong>{rider.amount >= limit && <span><Badge tone="warning">At the limit</Badge></span>}</div> },
    { key: "actions", header: "", align: "right", render: (rider) => canWrite
      ? <button type="button" className={`${small} ${ui.primary}`} onClick={() => setCounting(rider)} aria-label={`Count cash from ${rider.fullName}`}><HandCoinsIcon aria-hidden="true" /> Count cash</button> : null },
  ];

  return (
    <>
      <PageHeader title="Rider payments" description="Money customers pay at the door: cash the riders bring to the office, and mobile money paid to GreenFarm." />
      <section className={ui.statGrid} aria-label="Payment figures">
        <StatCard label="Cash with riders" icon={BanknoteIcon} value={data ? money(data.total) : "–"} note={data ? `${plural(data.riders.length, "rider")} to hand in` : undefined} />
        <StatCard label="Mobile money to check" icon={SmartphoneIcon} tone="warning" value={data ? number(data.momo.toCheck) : "–"} note="Payments riders recorded" />
        <StatCard label="Money not found" icon={TriangleAlertIcon} tone="danger" value={data ? number(data.momo.problems) : "–"} note="Payments to sort out" />
      </section>
      {!canWrite && <Notice tone="info">You can look at rider cash. Counting it and checking payments need permission to pay sellers and refund.</Notice>}
      {data && !data.settings.momoNumber && tab !== "settings" && <Notice tone="info">
        Riders take cash only for now. {superAdmin ? <>To accept mobile money too, <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setTab("settings")}>add GreenFarm's number</button></> : "To accept mobile money too, the Super Admin adds GreenFarm's number."}
      </Notice>}
      <Panel flush>
        <Tabs label="Rider cash sections" value={tab} onChange={setTab} tabs={[
          { value: "riders", label: "Cash with riders", ...(data && { count: data.riders.length }) },
          { value: "mobile-money", label: "Mobile money", ...(data && { count: data.momo.toCheck + data.momo.problems }) },
          { value: "hand-ins", label: "Hand-ins" },
          { value: "missing", label: "Missing cash", ...(data && { count: data.shortages.riders }) },
          { value: "settings", label: "Settings" },
        ]} />
        {tab === "riders" && <DataTable label="Cash with riders" columns={columns} rows={data?.riders ?? null} rowKey={(rider) => rider._id}
          rowTone={(rider) => (rider.amount >= limit ? "warning" : undefined)} loading={cash.loading} error={cash.error} onRetry={cash.reload}
          empty={{ icon: BanknoteIcon, title: "No rider is holding cash", text: "Cash appears here when a rider delivers an order paid in cash." }} />}
        {tab === "mobile-money" && <MobileMoney canWrite={canWrite} onChanged={cash.reload} />}
        {tab === "hand-ins" && <HandIns />}
        {tab === "missing" && <MissingCash canWrite={canWrite} onChanged={cash.reload} />}
      </Panel>
      {tab === "settings" && data && <RiderPaymentSettingsPanel key={data.settings.updatedAt ?? "default"} settings={data.settings} canWrite={superAdmin} onSaved={cash.reload} />}
      {counting && <HandInDialog rider={counting} onClose={() => { setCounting(null); cash.reload(); }} onSaved={() => { setCounting(null); cash.reload(); }} />}
    </>
  );
}

/** Mobile money payments in one state, with the check for each. Confirming is one tap; anything else asks for a note. */
function MobileMoney({ canWrite, onChanged }: { canWrite: boolean; onChanged: () => void }) {
  const [state, setState] = useState<MomoState>("pending");
  const [page, setPage] = useState(1);
  const list = useResource(`admin-mobile-money:${state}:${page}`, () => riderPaymentsApi.mobileMoney(state, page));
  const { admin } = useAdminAuth();
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES) ? adminLive(admin?._id) : null, "orders", list.reload);
  const [checking, setChecking] = useState<MomoPayment | null>(null);
  const [busy, setBusy] = useState("");
  const done = () => { setChecking(null); list.reload(); onChanged(); };
  const confirm = async (payment: MomoPayment) => {
    setBusy(payment._id);
    try {
      toast.success((await riderPaymentsApi.check(payment._id, "confirmed")).message);
      done();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to confirm this payment"));
    } finally {
      setBusy("");
    }
  };
  const columns: Column<MomoPayment>[] = [
    { key: "order", header: "Order", primary: true, render: (payment) => <Stack top={`#${payment.number}`} bottom={payment.customer} /> },
    { key: "reference", header: "Transaction ID", render: (payment) => <span className={ui.mono}>{payment.reference}</span> },
    { key: "amount", header: "Amount", align: "right", render: (payment) => <strong className={ui.num}>{money(payment.amount)}</strong> },
    { key: "rider", header: "Rider", render: (payment) => <Stack top={payment.rider?.fullName ?? "Unknown rider"} bottom={date(payment.at, true)} /> },
    ...(state === "pending" ? [] : [{ key: "check", header: "Checked", render: (payment: MomoPayment) => <Stack top={payment.check.note || "Money received"} bottom={`${payment.check.by ?? ""} · ${payment.check.at ? date(payment.check.at, true) : ""}`} /> }]),
    { key: "actions", header: "", align: "right", render: (payment) => !canWrite ? null : <div className={ui.actions}>
      {state !== "confirmed" && <button type="button" className={`${small} ${ui.primary}`} disabled={!!busy} onClick={() => { void confirm(payment); }} aria-label={`Money received for #${payment.number}`}><CheckIcon aria-hidden="true" /> Money received</button>}
      <button type="button" className={`${small} ${ui.secondary}`} disabled={!!busy} onClick={() => setChecking(payment)} aria-label={`Something is wrong with #${payment.number}`}>Something's wrong</button>
    </div> },
  ];
  return (
    <>
      <Toolbar end={<span className={ui.hint}>Compare each ID with GreenFarm's mobile money messages. The customer gets the receipt when you confirm.</span>}>
        <Segmented label="Payment state" value={state} onChange={(next) => { setState(next); setPage(1); }}
          options={[{ value: "pending", label: "To check" }, { value: "problem", label: "Not found" }, { value: "confirmed", label: "Received" }]} />
      </Toolbar>
      <DataTable label="Mobile money payments" columns={columns} rows={list.data?.payments ?? null} rowKey={(payment) => payment._id} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={{ icon: SmartphoneIcon, title: state === "pending" ? "Nothing to check" : state === "problem" ? "No missing payments" : "No confirmed payments yet" }} />
      {list.data && <Pagination page={list.data.pagination.page} totalPages={list.data.pagination.totalPages} total={list.data.pagination.total} pageSize={list.data.pagination.limit} noun="payments" onChange={setPage} />}
      {checking && <CheckPaymentDialog payment={checking} onClose={() => setChecking(null)} onSaved={done} />}
    </>
  );
}

/** Every hand-in, newest first. Records can't be changed. */
function HandIns() {
  const [page, setPage] = useState(1);
  const list = useResource(`admin-hand-ins:${page}`, () => riderPaymentsApi.handIns(page));
  const { admin } = useAdminAuth();
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES) ? adminLive(admin?._id) : null, "orders", list.reload);
  const columns: Column<HandIn>[] = [
    { key: "rider", header: "Rider", primary: true, render: (entry) => <Stack top={entry.partner?.fullName ?? "Unknown rider"} bottom={date(entry.createdAt, true)} /> },
    { key: "orders", header: "Orders", render: (entry) => <div className={ui.cellStack}><span>{number(entry.orders.length)}</span><span className={ui.cellSecondary}>{entry.orders.slice(0, 3).map((order) => `#${order.number}`).join(", ")}{entry.orders.length > 3 && ` +${entry.orders.length - 3}`}</span></div> },
    { key: "expected", header: "Expected", align: "right", render: (entry) => <span className={ui.num}>{money(entry.expected)}</span> },
    { key: "counted", header: "Counted", align: "right", render: (entry) => <strong className={ui.num}>{money(entry.counted)}</strong> },
    { key: "difference", header: "Difference", render: (entry) => entry.difference
      ? <div className={ui.cellStack}><span><Badge tone={entry.difference < 0 ? "danger" : "warning"}>{money(Math.abs(entry.difference))} {entry.difference < 0 ? "short" : "over"}</Badge></span><span className={ui.cellSecondary}>{entry.reason}</span></div>
      : <Badge tone="success">Correct</Badge> },
    { key: "by", header: "Counted by", render: (entry) => <span className={ui.cellSecondary}>{entry.by}</span> },
  ];
  return (
    <>
      <DataTable label="Cash hand-ins" columns={columns} rows={list.data?.handIns ?? null} rowKey={(entry) => entry._id} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={{ icon: HistoryIcon, title: "No hand-ins yet", text: "When you count a rider's cash, it is kept here." }} />
      {list.data && <Pagination page={list.data.pagination.page} totalPages={list.data.pagination.totalPages} total={list.data.pagination.total} pageSize={list.data.pagination.limit} noun="hand-ins" onChange={setPage} />}
    </>
  );
}
