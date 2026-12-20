/**
 * The finance part of a staff member's dashboard: the main figures of the last 30 days, and the money that needs
 * somebody today. Module: pages/admin. Parent: AdminDashboard.tsx, for people with a finance permission.
 * Props: none. Hooks: useResource. API: GET /admin/finance/overview (finance:read), the same sums as Money Overview;
 * nothing is added up here.
 */
import { Link } from "react-router-dom";
import { ArrowRightIcon, BanknoteIcon, HandCoinsIcon, LeafIcon, PartyPopperIcon, Undo2Icon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import StatCard from "../../../components/admin/StatCard";
import Badge from "../../../components/admin/Badge";
import { EmptyState, ErrorState } from "../../../components/admin/States";
import { financeApi } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { money, plural } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

export default function FinanceSummary() {
  const { data, error, reload } = useResource("dashboard-finance", () => financeApi.overview(30));
  if (!data && error) return <ErrorState message={error} onRetry={reload} />;
  const loading = <span className={ui.skeletonCell} style={{ width: 90, height: 26 }} aria-label="Loading" />;
  const now = data?.now;
  const work = now ? [
    { show: now.sellers.late > 0, urgent: true, title: `Pay ${plural(now.sellers.late, "seller")} now`, text: "The promised day has passed", to: "/admin/finance/sellers" },
    { show: data.payoutsOpen && now.sellers.ready > 0 && !now.sellers.late, title: "Pay sellers", text: `${money(now.sellers.ready)} can be paid`, to: "/admin/finance/sellers" },
    { show: now.sellers.sending > 0, title: "Finish the payments you started", text: `${money(now.sellers.sending)} is being sent. Record whether it went through.`, to: "/admin/finance/sellers?tab=payments" },
    { show: now.mobileMoneyToCheck.count > 0, title: "Check mobile money", text: `${plural(now.mobileMoneyToCheck.count, "payment")}, ${money(now.mobileMoneyToCheck.amount)}`, to: "/admin/delivery/cash?tab=mobile-money" },
    { show: now.cashWithRiders > 0, title: "Count riders' cash", text: `${money(now.cashWithRiders)} is still with riders`, to: "/admin/delivery/cash" },
    { show: now.shortages > 0, title: "Settle missing cash", text: `${money(now.shortages)} was missing from riders' cash`, to: "/admin/delivery/cash?tab=missing" },
  ].filter((entry) => entry.show) : [];
  return (
    <>
      <section className={ui.statGrid} aria-label="Money figures">
        <StatCard label="GreenFarm's income" icon={LeafIcon} value={data ? money(data.income) : loading} note="Last 30 days" to="/admin/finance" />
        <StatCard label="Owed to sellers now" icon={HandCoinsIcon} tone="warning" value={now ? money(now.sellers.total) : loading} note={now ? `${money(now.sellers.ready)} can be paid` : undefined} to="/admin/finance/sellers" />
        <StatCard label="Cash with riders" icon={BanknoteIcon} value={now ? money(now.cashWithRiders) : loading} note="Not handed in yet" to="/admin/delivery/cash" />
        <StatCard label="Refunds" icon={Undo2Icon} value={data ? money(data.refunds.total) : loading} note={data ? `${plural(data.refunds.count, "refund")} in 30 days` : undefined} to="/admin/finance/refunds" />
      </section>
      {now && <Panel flush title="Money to look after today">
        {work.length ? <ul className={styles.list}>
          {work.map((entry) => <li key={entry.title} className={styles.listItem}>
            <div className={styles.listMain}><span className={styles.name}>{entry.title}</span><span className={styles.meta}>{entry.text}</span></div>
            {entry.urgent && <Badge tone="danger">Late</Badge>}
            <Link to={entry.to} className={`${ui.button} ${ui.secondary} ${ui.small}`} aria-label={`Open: ${entry.title}`}>Open <ArrowRightIcon aria-hidden="true" /></Link>
          </li>)}
        </ul> : <EmptyState icon={PartyPopperIcon} title="Nothing is waiting" text="Cash to count, payments to check and sellers to pay appear here." />}
      </Panel>}
    </>
  );
}
