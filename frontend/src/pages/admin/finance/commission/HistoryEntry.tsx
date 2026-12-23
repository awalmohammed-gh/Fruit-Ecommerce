/** One change of a rule: who, when, what it was before and is after, and the reason. Module: admin, finance. */
import type { ReactNode } from "react";
import type { Rule, RuleChange } from "../../../../frontApisRoute/finance";
import { date } from "../../lib/format";
import { ruleLines } from "./ruleText";
import styles from "./commission.module.css";

const Lines = ({ label, lines }: { label: string; lines: string[] }) => <div><dt>{label}</dt>{lines.map((line, index) => <dd key={index}>{line}</dd>)}</div>;

interface HistoryEntryProps { title?: ReactNode; entry: RuleChange; before: Rule | null; /** What was there before isn't kept any more. */ cut: boolean; sizeName: (id: string) => string | undefined }

export default function HistoryEntry({ title, entry, before, cut, sizeName }: HistoryEntryProps) {
  return (
    <li>
      {title}
      <p className={styles.who}><strong>{date(entry.at, true)}</strong> by {entry.by}{entry.from && <> · counts from {date(entry.from)}</>}</p>
      {entry.reason && <p className={styles.reason}>“{entry.reason}”</p>}
      <dl className={styles.change}>
        <Lines label="Before" lines={before ? ruleLines(before, sizeName) : [cut ? "Not kept any more" : "Nothing of its own"]} />
        <Lines label="Saved" lines={ruleLines(entry, sizeName)} />
      </dl>
    </li>
  );
}
