/** SourceIcon: a source of income as a small tile in its own colour. Module: admin, revenue. */
import { HandCoinsIcon, ImageIcon, LeafIcon, RocketIcon, StoreIcon, TruckIcon, type LucideIcon } from "lucide-react";
import type { IncomeSource } from "../../../frontApisRoute/finance";
import styles from "./revenue.module.css";

const ICONS: Record<IncomeSource, LucideIcon> = { "own-goods": LeafIcon, commission: HandCoinsIcon, delivery: TruckIcon, "product-boosts": RocketIcon, "store-adverts": StoreIcon, "brand-adverts": ImageIcon };

export default function SourceIcon({ source }: { source: IncomeSource }) {
  const Icon = ICONS[source];
  return <span className={styles.sourceIcon} data-source={source} aria-hidden="true"><Icon /></span>;
}
