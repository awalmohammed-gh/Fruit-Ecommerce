/** UnitSwitch: Daily, Weekly or Monthly columns for a chart. Module: admin, revenue. `off` says why a choice can't be used now. */
import styles from "./revenue.module.css";

interface UnitSwitchProps<T extends string> { value: T; options: { value: T; label: string; off?: string | false }[]; onChange: (value: T) => void }

export default function UnitSwitch<T extends string>({ value, options, onChange }: UnitSwitchProps<T>) {
  return (
    <div className={styles.units} role="group" aria-label="Columns by">
      {options.map((option) => <button key={option.value} type="button" aria-pressed={option.value === value} disabled={!!option.off} title={option.off || undefined} onClick={() => onChange(option.value)}>{option.label}</button>)}
    </div>
  );
}
