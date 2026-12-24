/**
 * OrderCards: the six figures at the top of the admin Orders page; each opens its tab. Module: pages/admin/orders.
 * Parent: AdminOrders.tsx. Props: overview (undefined while loading), stage (the open tab).
 * The small lines are the orders placed per day in the last 14 days, by the stage they are in now (lib/orderPage.ts).
 */
import { Link } from "react-router-dom";
import { ArrowDownRightIcon, ArrowUpRightIcon, CheckIcon, ClockIcon, PackageIcon, ShoppingBagIcon, TruckIcon, XIcon, type LucideIcon } from "lucide-react";
import type { OrdersOverview } from "../../../frontApisRoute/orders";
import { trendPaths } from "../lib/dashboard";
import { number } from "../lib/format";
import { orderCards, type CardTone, type OrderCard } from "../lib/orderPage";
import styles from "./orders.module.css";

const ICONS: Record<CardTone, LucideIcon> = { all: ShoppingBagIcon, pending: ClockIcon, processing: PackageIcon, out: TruckIcon, completed: CheckIcon, cancelled: XIcon };

function Card({ card, open }: { card: OrderCard; open: boolean }) {
  const { tone, label, stage, value, line, note, change } = card, Icon = ICONS[tone], paths = trendPaths(line);
  return (
    <Link to={stage ? `/admin/orders?stage=${stage}` : "/admin/orders"} className={styles.card} data-tone={tone} aria-current={open ? "true" : undefined}>
      <span className={styles.cardIcon} aria-hidden="true"><Icon /></span>
      <span className={styles.cardLabel}>{label}</span>
      <strong className={styles.cardValue}>{number(value)}</strong>
      <span className={styles.cardNote}>
        {!!change && <b data-way={change > 0 ? "up" : "down"}>{change > 0 ? <ArrowUpRightIcon aria-hidden="true" /> : <ArrowDownRightIcon aria-hidden="true" />}{change > 0 ? "+" : ""}{change}%</b>} {note}
      </span>
      {/* A flat line says nothing, so it is left out. */}
      {line.some((point) => point > 0) && <svg className={styles.cardLine} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d={paths.area} /><path d={paths.line} /></svg>}
    </Link>
  );
}

export default function OrderCards({ overview, stage }: { overview: OrdersOverview | undefined; stage: string }) {
  if (!overview) return <section className={styles.cards} aria-label="Loading the order figures">{Array.from({ length: 6 }, (_, index) => <span key={index} className={styles.cardLoading} />)}</section>;
  return (
    <section className={styles.cards} aria-label="Order figures">
      {orderCards(overview).map((card) => <Card key={card.tone} card={card} open={!!card.stage && card.stage === stage} />)}
    </section>
  );
}
