/**
 * PartsList: a chart's parts in words: colour, name, amount and percentage. Module: admin, Money overview.
 * It carries every figure of the chart beside it, so nobody depends on the colours or on hovering.
 * Props: parts, active (the highlighted part), onActive (when the pointer enters or leaves a row).
 */
import { money } from "../../lib/format";
import { shareText, type MoneyPart, type MoneyTone } from "../../lib/moneyOverview";
import styles from "./moneyOverview.module.css";

interface PartsListProps { parts: MoneyPart[]; active: MoneyTone | null; onActive: (tone: MoneyTone | null) => void }

export default function PartsList({ parts, active, onActive }: PartsListProps) {
  return (
    <ul className={styles.parts} onPointerLeave={() => onActive(null)}>
      {parts.map((part) => (
        <li key={part.tone} data-money={part.tone} className={part.tone === active ? styles.partActive : undefined} onPointerEnter={() => onActive(part.tone)}>
          <span className={styles.dot} aria-hidden="true" />
          <span className={styles.partName}>{part.label}</span>
          <strong>{money(part.amount)}</strong>
          <span className={styles.share}>{shareText(part.share)}</span>
        </li>
      ))}
    </ul>
  );
}
