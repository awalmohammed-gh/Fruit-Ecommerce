/**
 * FigureCards: the row of coloured numbers under the band; each opens its list. Module: pages/admin/delivery, used by
 * the three delivery pages. Props: label (for screen readers), cards (null while loading), slots (how many are coming).
 */
import { Link } from "react-router-dom";
import { ChevronRightIcon, type LucideIcon } from "lucide-react";
import { number } from "../lib/format";
import styles from "./delivery.module.css";

export interface FigureCard { tone: "green" | "blue" | "amber" | "red" | "plain"; icon: LucideIcon; label: string; value: number; note: string; to: string; open: boolean }

export default function FigureCards({ label, cards, slots = 4 }: { label: string; cards: FigureCard[] | null; slots?: number }) {
  return (
    <nav className={styles.cards} aria-label={label} aria-busy={!cards} data-slots={slots}>
      {cards ? cards.map(({ tone, icon: Icon, label: name, value, note, to, open }) => (
        <Link key={name} to={to} className={styles.card} data-tone={tone} aria-current={open ? "true" : undefined}>
          <span className={styles.cardIcon} aria-hidden="true"><Icon /></span>
          <span className={styles.cardWords}><b>{name}</b><strong>{number(value)}</strong><small>{note}</small></span>
          <ChevronRightIcon aria-hidden="true" />
        </Link>
      )) : Array.from({ length: slots }, (_, index) => <span key={index} className={styles.cardLoading} />)}
    </nav>
  );
}
