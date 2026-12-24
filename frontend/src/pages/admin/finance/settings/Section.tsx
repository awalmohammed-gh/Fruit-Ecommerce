/**
 * The pieces every part of the Tax & money settings page is made of. Module: admin, finance.
 * Section: a card with an icon, a title, what it is for, and its state on the right. SwitchRow: one on/off setting.
 * Example: what the values typed so far would do, worked out on a small sum.
 */
import type { ReactNode } from "react";
import { EyeIcon, type LucideIcon } from "lucide-react";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./settings.module.css";

interface SectionProps { id: string; icon: LucideIcon; title: string; text: string; side?: ReactNode; children: ReactNode }

/** tabIndex: the cards at the top of the page move the focus here (SummaryCards.tsx). */
export const Section = ({ id, icon: Icon, title, text, side, children }: SectionProps) => (
  <section id={id} className={styles.section} aria-labelledby={`${id}-title`} tabIndex={-1}>
    <header className={styles.sectionHead}>
      <Icon className={styles.sectionIcon} aria-hidden="true" />
      <div className={styles.sectionTitle}>
        <h2 id={`${id}-title`}>{title}</h2>
        <p>{text}</p>
      </div>
      {side}
    </header>
    <div className={styles.sectionBody}>{children}</div>
  </section>
);

interface SwitchRowProps { title: string; text: string; checked: boolean; onChange: (checked: boolean) => void }

export const SwitchRow = ({ title, text, checked, onChange }: SwitchRowProps) => (
  <label className={styles.switchRow}>
    <span className={styles.rowText}><b>{title}</b>{text}</span>
    <input type="checkbox" role="switch" className={ui.switch} checked={checked} onChange={(event) => onChange(event.target.checked)} />
  </label>
);

interface ExampleProps { title: string; rows: { label: string; value: string }[]; total?: { label: string; value: string } }

export const Example = ({ title, rows, total }: ExampleProps) => (
  <aside className={styles.example} aria-live="polite">
    <h3><EyeIcon aria-hidden="true" /> {title}</h3>
    <dl>
      {rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
      {total && <div className={styles.exampleTotal}><dt>{total.label}</dt><dd>{total.value}</dd></div>}
    </dl>
  </aside>
);
