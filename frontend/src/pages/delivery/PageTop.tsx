/**
 * PageTop and PeriodTabs: the heading and the period buttons shared by the rider's Delivery History and Earnings pages.
 * Module: pages/delivery.
 * - PageTop: icon, title, text.
 * - PeriodTabs: the periods, the chosen one's key, onChoose.
 */
import type { LucideIcon } from "lucide-react";
import styles from "./PageTop.module.css";

export function PageTop({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <header className={styles.top}>
      <span aria-hidden="true"><Icon /></span>
      <div><h1>{title}</h1><p>{text}</p></div>
    </header>
  );
}

export function PeriodTabs<Key extends string>({ periods, chosen, onChoose }: { periods: readonly { key: Key; label: string }[]; chosen: Key; onChoose: (key: Key) => void }) {
  return (
    <div className={styles.periods} role="group" aria-label="Period">
      {periods.map(({ key, label }) => <button key={key} type="button" aria-pressed={chosen === key} onClick={() => onChoose(key)}>{label}</button>)}
    </div>
  );
}
