/**
 * FigureGroups: the dashboard's five small panels of three figures: Sellers, Catalogue, Delivery performance, Orders
 * status and GreenFarm inventory. Module: pages/admin/dashboard.
 * Props: overview, products (GreenFarm's own stock counts; null while loading or not allowed), threshold (the low-stock
 * limit). The server leaves out blocks the operator may not see, and their panels with them. An odd last panel fills
 * its row. Every figure opens the list it counts.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, BoxesIcon, ClipboardListIcon, PackageIcon, StoreIcon, TruckIcon, type LucideIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import type { PlatformOverview } from "../../../frontApisRoute/platformAdmin";
import type { ProductStats } from "../../../frontApisRoute/products";
import { number, plural } from "../lib/format";
import styles from "./dashboard.module.css";

type Tone = "success" | "warning" | "danger" | "neutral";
interface FigureProps { value: ReactNode; label: string; note: string; tone: Tone; to?: string }
const percent = (value: number | null) => (value === null ? "–" : `${value}%`);

function Figure({ value, label, note, tone, to }: FigureProps) {
  const body = <><strong>{value}</strong><span className={styles.figureLabel} data-tone={tone}>{label}</span><small>{note}</small></>;
  return to ? <Link to={to} className={styles.figure}>{body}</Link> : <div className={styles.figure}>{body}</div>;
}

function Group({ icon, title, description, link, to, figures }: { icon: LucideIcon; title: string; description: string; link: string; to: string; figures: FigureProps[] }) {
  return (
    <Panel flush className={styles.panel} icon={icon} title={title} description={description} actions={<Link to={to} className={styles.more}>{link} <ArrowRightIcon aria-hidden="true" /></Link>}>
      <div className={styles.figures}>{figures.map((figure) => <Figure key={figure.label} {...figure} />)}</div>
    </Panel>
  );
}

export default function FigureGroups({ overview, products, threshold }: { overview: PlatformOverview | undefined; products: ProductStats | null; threshold: number }) {
  const { sellers, catalogue, delivery, orders } = overview ?? {};
  if (!sellers && !catalogue && !delivery && !orders && !products) return null;
  return (
    <div className={styles.groups}>
      {sellers && <Group icon={StoreIcon} title="Sellers" description="Independent sellers and their status" link="All sellers" to="/admin/vendors" figures={[
        { value: number(sellers.active), label: "Live", note: `${number(sellers.paused)} paused by the seller`, tone: "success", to: "/admin/vendors?status=approved" },
        { value: number(sellers.suspended), label: "Suspended", note: "Stopped by GreenFarm", tone: "neutral", to: "/admin/vendors?status=suspended" },
        { value: number(sellers.pendingApplications), label: "Applications", note: `${number(sellers.changesRequested)} waiting on changes`, tone: "warning", to: "/admin/seller-applications" },
      ]} />}
      {catalogue && <Group icon={PackageIcon} title="Catalogue" description="Listings on sale, and ones to check" link="Manage catalogue" to="/admin/marketplace/products" figures={[
        { value: number(catalogue.live), label: "Live products", note: `${number(catalogue.greenFarm)} GreenFarm · ${number(catalogue.sellers)} sellers`, tone: "success" },
        { value: number(catalogue.awaitingReview), label: "Waiting for review", note: "Published by sellers", tone: "warning", to: "/admin/marketplace/products?state=review" },
        { value: number(catalogue.reported), label: "Reported", note: "Open shopper reports", tone: "danger", to: "/admin/marketplace/products?state=reported" },
      ]} />}
      {delivery && <Group icon={TruckIcon} title="Delivery performance" description={`Orders placed in the last ${delivery.windowDays} days`} link="View deliveries" to="/admin/delivery/assignments?status=all" figures={[
        { value: percent(delivery.deliveredRate), label: "Delivered", note: `${plural(delivery.delivered, "order")} · ${number(delivery.cancelled)} cancelled`, tone: "success", to: "/admin/delivery/assignments?status=delivered" },
        { value: delivery.averageDeliveryHours === null ? "–" : `${delivery.averageDeliveryHours} h`, label: "Average time", note: "From order to delivery", tone: "neutral" },
        { value: number(delivery.failedAttempts), label: "Failed attempts", note: `${number(delivery.underWay)} on the way now`, tone: "danger", to: "/admin/delivery/assignments?status=failed" },
      ]} />}
      {orders && <Group icon={ClipboardListIcon} title="Orders status" description="Every order so far, by stage" link="All orders" to="/admin/orders" figures={[
        { value: number(orders.stages.pending), label: "Pending", note: `${number(orders.stages.processing)} being prepared or sent`, tone: "warning", to: "/admin/orders?stage=pending" },
        { value: number(orders.stages.completed), label: "Completed", note: "Delivered or collected", tone: "success", to: "/admin/orders?stage=completed" },
        { value: number(orders.stages.cancelled), label: "Cancelled", note: "Not fulfilled", tone: "danger", to: "/admin/orders?stage=cancelled" },
      ]} />}
      {products && <Group icon={BoxesIcon} title="GreenFarm inventory" description={`GreenFarm's own products, not sellers' stock. Low means fewer than ${number(threshold)} units`} link="Manage inventory" to="/admin/inventory" figures={[
        { value: number(products.inStock), label: "In stock", note: "Ready to buy", tone: "success", to: "/admin/inventory?stock=in" },
        { value: number(products.lowStock), label: "Low stock", note: "Restock soon", tone: "warning", to: "/admin/inventory/low-stock" },
        { value: number(products.outOfStock), label: "Out of stock", note: "Can't be ordered", tone: "danger", to: "/admin/inventory?stock=out" },
      ]} />}
    </div>
  );
}
