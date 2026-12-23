/** QuickActions: links to the finance work done most often, at the foot of the Money overview. Module: admin, finance. */
import { Link } from "react-router-dom";
import { ArrowRightIcon, BikeIcon, HistoryIcon, SlidersHorizontalIcon, StoreIcon, ZapIcon } from "lucide-react";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./moneyOverview.module.css";

const ACTIONS = [
  { to: "/admin/finance/sellers", label: "Pay sellers", icon: StoreIcon },
  { to: "/admin/delivery/cash", label: "Rider payments", icon: BikeIcon },
  { to: "/admin/finance/sellers?tab=payments", label: "Payment history", icon: HistoryIcon },
  { to: "/admin/finance/settings", label: "Tax & money settings", icon: SlidersHorizontalIcon },
];

export default function QuickActions() {
  return (
    <section className={`${styles.card} ${styles.actions}`}>
      <div className={styles.flowHead}>
        <span className={styles.tile} aria-hidden="true"><ZapIcon /></span>
        <div>
          <h2>Quick actions</h2>
          <p>The finance work you do most.</p>
        </div>
      </div>
      <nav aria-label="Quick actions" className={styles.actionLinks}>
        {ACTIONS.map(({ to, label, icon: Icon }, index) => (
          <Link key={to} to={to} className={`${ui.button} ${index === 0 ? ui.primary : ui.secondary}`}>
            <Icon aria-hidden="true" /> {label} <ArrowRightIcon aria-hidden="true" />
          </Link>
        ))}
      </nav>
    </section>
  );
}
