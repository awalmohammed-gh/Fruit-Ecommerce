/** PeriodPicker: the dashboard's period and its dates. Module: pages/admin/dashboard. The real <select> lies invisible over the card, so keyboards and phones get their own list. */
import { CalendarDaysIcon, ChevronDownIcon } from "lucide-react";
import { periodLabel, periodRange, PERIODS } from "../lib/dashboard";
import styles from "./dashboard.module.css";

export default function PeriodPicker({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  return (
    <div className={styles.period}>
      <CalendarDaysIcon aria-hidden="true" />
      <div aria-hidden="true"><strong>{periodLabel(days)}</strong><span>{periodRange(days)}</span></div>
      <ChevronDownIcon aria-hidden="true" />
      <select aria-label="Period" value={days} onChange={(event) => onChange(Number(event.target.value))}>
        {PERIODS.map((period) => <option key={period.days} value={period.days}>{period.label}</option>)}
      </select>
    </div>
  );
}
