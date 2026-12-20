/**
 * The pages a staff member can open, as large tiles at the top of their dashboard. Module: pages/admin.
 * Parent: AdminDashboard.tsx, for everyone but the Super Admin. Someone with many pages uses the menu instead.
 * Props: admin. No state and no requests: the tiles are the person's own menu (lib/navigation.ts), so they never show a
 * page that isn't theirs.
 */
import { Link } from "react-router-dom";
import type { AdminAccount } from "../../../frontApisRoute/auth";
import { visibleAdminNavigation } from "../lib/navigation";
import styles from "../../seller/SellerLayout.module.css";

const MOST_TILES = 8;

export default function StaffPages({ admin }: { admin: AdminAccount }) {
  const pages = visibleAdminNavigation(admin).flatMap((section) => section.items)
    .filter(({ to }) => to !== "/admin/dashboard" && to !== "/admin/settings");
  if (!pages.length || pages.length > MOST_TILES) return null;
  return (
    <nav className={styles.tasks} aria-label="Your pages">
      {pages.map(({ to, label, icon: Icon }) => (
        <Link key={to} to={to} className={styles.task}>
          <span className={styles.taskIcon}><Icon aria-hidden="true" /></span>
          <span className={styles.taskText}><strong>{label}</strong></span>
        </Link>
      ))}
    </nav>
  );
}
