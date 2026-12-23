/**
 * UrgentStrip: the "Action Center" at the top of the admin dashboard: how much is waiting, each with a button to where
 * it is done. Module: pages/admin/dashboard. Props: items (lib/dashboard.ts urgentItems, only what the operator may
 * see). Red while anything waits, calm green when nothing does.
 */
import { Link } from "react-router-dom";
import { ArrowRightIcon, BikeIcon, CircleAlertIcon, CircleCheckIcon, PackageIcon, TriangleAlertIcon, UserRoundPlusIcon, type LucideIcon } from "lucide-react";
import { number } from "../lib/format";
import type { UrgentKey } from "../lib/dashboard";
import styles from "./dashboard.module.css";

const ITEMS: Record<UrgentKey, { icon: LucideIcon; label: string; action: string; to: string; tone: "danger" | "warning" | "success" }> = {
  waiting: { icon: BikeIcon, label: "Orders waiting for a rider", action: "Assign riders", to: "/admin/delivery/assignments?status=waiting", tone: "danger" },
  stock: { icon: PackageIcon, label: "Products low or out of stock", action: "Review stock", to: "/admin/inventory/low-stock", tone: "warning" },
  applications: { icon: UserRoundPlusIcon, label: "Vendor applications to decide", action: "Review applications", to: "/admin/seller-applications", tone: "success" },
  // An order whose delivery failed goes back to the ones waiting for a rider, where it is given to another.
  failed: { icon: CircleAlertIcon, label: "Failed deliveries to send again", action: "Resolve now", to: "/admin/delivery/assignments?status=waiting", tone: "danger" },
};

export default function UrgentStrip({ items }: { items: { key: UrgentKey; count: number }[] }) {
  if (!items.length) return null;
  const busy = items.some((item) => item.count > 0);
  return (
    <section className={styles.urgent} data-busy={busy || undefined} aria-labelledby="action-center">
      <div className={styles.urgentHead}>
        {busy ? <TriangleAlertIcon aria-hidden="true" /> : <CircleCheckIcon aria-hidden="true" />}
        <div><h2 id="action-center">Action Center</h2><p>{busy ? "Urgent items that need your attention" : "Nothing urgent is waiting"}</p></div>
      </div>
      <ul>
        {items.map(({ key, count }) => {
          const { icon: Icon, label, action, to, tone } = ITEMS[key];
          return (
            <li key={key} className={styles.urgentItem} data-tone={count ? tone : "calm"}>
              <p className={styles.urgentCount}><Icon aria-hidden="true" /><strong>{number(count)}</strong></p>
              <p className={styles.urgentLabel}>{label}</p>
              {count > 0 ? <Link to={to}>{action} <ArrowRightIcon aria-hidden="true" /></Link> : <span className={styles.urgentDone}>All done</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
