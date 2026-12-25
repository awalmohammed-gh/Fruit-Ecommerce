/**
 * RevenueHead: the top of the Revenue page, the same on both tabs so nothing moves when switching. Module: admin, revenue.
 * Props: tab (null: this person has no tabs), onTab, description, children (the period and the Export button).
 */
import type { ReactNode } from "react";
import { CoinsIcon } from "lucide-react";
import styles from "./revenue.module.css";

export type RevenueTab = "income" | "sales";
const TABS: { value: RevenueTab; label: string }[] = [{ value: "income", label: "GreenFarm's Income" }, { value: "sales", label: "Marketplace Sales" }];

export default function RevenueHead({ tab, onTab, description, children }: { tab: RevenueTab | null; onTab: (tab: RevenueTab) => void; description: string; children: ReactNode }) {
  return (
    <>
      <header className={styles.head}>
        <span className={styles.headIcon} aria-hidden="true"><CoinsIcon /></span>
        <div className={styles.headText}><h1>Revenue & Financial Analytics</h1><p>{description}</p></div>
        <div className={styles.headActions}>{children}</div>
      </header>
      {tab && (
        <div className={styles.tabs} role="tablist" aria-label="What to show">
          {TABS.map(({ value, label }) => <button key={value} type="button" role="tab" aria-selected={value === tab} onClick={() => onTab(value)}>{label}</button>)}
        </div>
      )}
    </>
  );
}
