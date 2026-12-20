/**
 * QuickTasks: the first thing on a seller's Home page, as large buttons named after what they want to do ("Add a
 * product"), so nobody has to know which page does it. Module: pages/seller. Parent: SellerOverview.tsx, for a
 * business that can sell now.
 * Props: seller (its permissions decide which tasks show), path (builds workspace links), toPack (orders to confirm or
 * pack; null while loading or not visible to this member). No state and no requests.
 * Security: links only; the server authorizes every page's requests again.
 */
import { Link } from "react-router-dom";
import { BanknoteIcon, BoxesIcon, PackagePlusIcon, ShoppingBagIcon } from "lucide-react";
import type { Seller } from "../../frontApisRoute/vendors";
import { plural } from "../admin/lib/format";
import styles from "./SellerLayout.module.css";

export default function QuickTasks({ seller, path, toPack }: { seller: Seller; path: (to: string) => string; toPack: number | null }) {
  const can = (permission: string) => seller.permissions.includes(permission);
  const tasks = [
    ...(can("catalog:write") ? [
      { to: "products/new", icon: PackagePlusIcon, title: "Add a product", text: "Four short steps" },
      { to: "inventory", icon: BoxesIcon, title: "Update stock", text: "Say how many you have" },
      { to: "products", icon: BanknoteIcon, title: "Change a price", text: "Choose the product, then Edit" },
    ] : []),
    ...(can("orders:read") ? [
      { to: "orders", icon: ShoppingBagIcon, title: "See your orders", text: toPack ? `${plural(toPack, "order")} to confirm or pack` : toPack === 0 ? "Nothing waiting" : "What customers bought" },
    ] : []),
  ];
  if (!tasks.length) return null;
  return (
    <nav className={styles.tasks} aria-label="What do you want to do?">
      {tasks.map(({ to, icon: Icon, title, text }) => (
        <Link key={to} to={path(to)} className={styles.task} data-attention={(to === "orders" && !!toPack) || undefined}>
          <span className={styles.taskIcon}><Icon aria-hidden="true" /></span>
          <span className={styles.taskText}><strong>{title}</strong><span>{text}</span></span>
        </Link>
      ))}
    </nav>
  );
}
