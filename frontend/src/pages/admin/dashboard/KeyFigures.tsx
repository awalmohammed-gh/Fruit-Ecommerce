/**
 * KeyFigures: the five headline cards of the admin dashboard, each for the chosen period with its trend line. Module:
 * pages/admin/dashboard. Props: overview (undefined while loading), days.
 * Sales, revenue and orders compare with the same length of time before; customers and sellers say how many joined,
 * as a percentage of a handful says little. Cards show only for operators the server sends the figure to.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CoinsIcon, LeafIcon, ShoppingBagIcon, StoreIcon, UsersRoundIcon, type LucideIcon } from "lucide-react";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { adminCan } from "../../../frontApisRoute/auth";
import type { Growth, PlatformOverview, Trend } from "../../../frontApisRoute/platformAdmin";
import { changeOf, trendPaths } from "../lib/dashboard";
import { money, number } from "../lib/format";
import styles from "./dashboard.module.css";

interface CardProps { icon: LucideIcon; label: string; to: string; value: string; line: number[]; note: string; children: ReactNode }

function Card({ icon: Icon, label, to, value, line, note, children }: CardProps) {
  const paths = trendPaths(line);
  return (
    <Link to={to} className={styles.key}>
      <Icon className={styles.keyIcon} aria-hidden="true" />
      <span className={styles.keyLabel}>{label}</span>
      <strong className={styles.keyValue}>{value}</strong>
      <span className={styles.keyChange}>{children}</span>
      <span className={styles.keyNote}>{note}</span>
      <svg className={styles.keyTrend} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
        <path d={paths.area} className={styles.trendArea} /><path d={paths.line} className={styles.trendLine} />
      </svg>
    </Link>
  );
}

/** "▲ +12% vs previous 30 days"; in words when there was nothing before. */
function Compared({ trend, days }: { trend: Trend; days: number }) {
  const value = changeOf(trend.current, trend.previous);
  if (value === null) return <><b data-way="up">New</b> none in the {days} days before</>;
  return <><b data-way={value > 0 ? "up" : value < 0 ? "down" : "same"}>{value > 0 ? "▲ +" : value < 0 ? "▼ " : ""}{value}%</b> vs previous {days} days</>;
}
const Joined = ({ growth }: { growth: Growth }) => <><b data-way={growth.joined ? "up" : "same"}>{growth.joined ? `▲ +${number(growth.joined)}` : "No"} new</b> in {growth.days} days</>;

export default function KeyFigures({ overview }: { overview: PlatformOverview | undefined }) {
  const { admin } = useAdminAuth();
  const canSales = adminCan(admin, "reports:read"), canCustomers = adminCan(admin, "customers:read", "customers:write"), canSellers = adminCan(admin, "vendors:read", "vendors:manage");
  const cards = (canSales ? 3 : 0) + (canCustomers ? 1 : 0) + (canSellers ? 1 : 0);
  if (!cards) return null;
  if (!overview) return <section className={styles.keys} aria-label="Loading the marketplace figures">{Array.from({ length: cards }, (_, index) => <span key={index} className={styles.keyLoading} />)}</section>;
  const { sales, customers, sellers } = overview;
  return (
    <section className={styles.keys} aria-label="Marketplace figures">
      {sales && <>
        <Card icon={CoinsIcon} label="Gross marketplace sales" to="/admin/revenue" value={money(sales.trend.grossSales.current)} line={sales.trend.grossSales.line}
          note={`${money(sales.allTime.grossSales)} since the start`}><Compared trend={sales.trend.grossSales} days={sales.trend.days} /></Card>
        <Card icon={LeafIcon} label="GreenFarm revenue" to="/admin/revenue" value={money(sales.trend.platformRevenue.current)} line={sales.trend.platformRevenue.line}
          note={`${money(sales.allTime.platformRevenue)} since the start`}><Compared trend={sales.trend.platformRevenue} days={sales.trend.days} /></Card>
        <Card icon={ShoppingBagIcon} label="Orders" to={adminCan(admin, "orders:read", "orders:write") ? "/admin/orders" : "/admin/revenue"} value={number(sales.trend.orders.current)} line={sales.trend.orders.line}
          note={`${number(sales.totalOrders)} since the start`}><Compared trend={sales.trend.orders} days={sales.trend.days} /></Card>
      </>}
      {customers && <Card icon={UsersRoundIcon} label="Customers" to="/admin/customers" value={number(customers.total)} line={customers.trend.line}
        note={`${number(customers.active)} active`}><Joined growth={customers.trend} /></Card>}
      {sellers && <Card icon={StoreIcon} label="Active sellers" to="/admin/vendors?status=approved" value={number(sellers.active)} line={sellers.trend.line}
        note={`${number(sellers.registered)} registered`}><Joined growth={sellers.trend} /></Card>}
    </section>
  );
}
