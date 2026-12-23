/**
 * Pills: a row of buttons of which one is chosen, for the kinds of package and the filters of the admin Boosts page.
 * Module: pages/admin (Marketing). Props: label (for screen readers), value, options, onChange. On a phone the row
 * scrolls sideways.
 */
import styles from "./boosts.module.css";

interface PillsProps<T extends string> { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }

export default function Pills<T extends string>({ label, value, options, onChange }: PillsProps<T>) {
  return (
    <div className={styles.pills} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" className={styles.pill} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}
