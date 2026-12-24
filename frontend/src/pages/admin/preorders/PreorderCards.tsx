/**
 * PreorderCards: the four figures of the admin Pre-orders page. Module: pages/admin/preorders. Parent: AdminPreorders.tsx.
 * Props: figures (undefined while loading), hrefs (where a card leads; a card without one is not a link).
 * What each says, and what its small line counts, is in lib/preorderPage.ts.
 */
import { Link } from "react-router-dom";
import { ArrowDownIcon, ArrowUpIcon, CircleAlertIcon, CoinsIcon, ShoppingBagIcon, TriangleAlertIcon, TruckIcon, type LucideIcon } from "lucide-react";
import type { PlatformPreorders } from "../../../frontApisRoute/preorders";
import { trendPaths } from "../lib/dashboard";
import { money, number } from "../lib/format";
import { preorderCards, type CardTone, type PreorderCard } from "../lib/preorderPage";
import styles from "./preorders.module.css";

const ICONS: Record<CardTone, LucideIcon> = { orders: ShoppingBagIcon, value: CoinsIcon, waiting: TruckIcon, late: TriangleAlertIcon };

function Card({ card, to }: { card: PreorderCard; to: string | undefined }) {
  const { tone, label, value, line, about, note, change, alert } = card, Icon = ICONS[tone], paths = trendPaths(line);
  const inside = (
    <>
      <span className={styles.cardIcon} aria-hidden="true"><Icon /></span>
      <span className={styles.cardLabel}>{label}</span>
      <strong className={styles.cardValue}>{tone === "value" ? money(value) : number(value)}</strong>
      <span className={styles.cardNote} data-alert={alert || undefined}>
        {alert && <CircleAlertIcon aria-hidden="true" />}
        {!!change && <b data-way={change > 0 ? "up" : "down"}>{change > 0 ? <ArrowUpIcon aria-hidden="true" /> : <ArrowDownIcon aria-hidden="true" />}{change > 0 ? "+" : ""}{number(change)}%</b>} {note}
      </span>
      {/* A flat line says nothing, so it is left out. */}
      {new Set(line).size > 1 && <svg className={styles.cardLine} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d={paths.area} /><path d={paths.line} /></svg>}
    </>
  );
  return to ? <Link to={to} className={styles.card} data-tone={tone} title={about}>{inside}</Link> : <div className={styles.card} data-tone={tone} title={about}>{inside}</div>;
}

export default function PreorderCards({ figures, hrefs }: { figures: PlatformPreorders["figures"] | undefined; hrefs: Partial<Record<CardTone, string>> }) {
  if (!figures) return <section className={styles.cards} aria-label="Loading the pre-order figures">{Array.from({ length: 4 }, (_, index) => <span key={index} className={styles.cardLoading} />)}</section>;
  return <section className={styles.cards} aria-label="Pre-order figures">{preorderCards(figures).map((card) => <Card key={card.tone} card={card} to={hrefs[card.tone]} />)}</section>;
}
