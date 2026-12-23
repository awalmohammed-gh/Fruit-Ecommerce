/** One place's rule in a table cell: its percentage, its first price ranges, and a change already planned. Module: admin, finance. */
import { CalendarClockIcon } from "lucide-react";
import type { PlaceRule, Rate } from "../../../../frontApisRoute/finance";
import { percentText } from "../../../../utils/commission";
import { hasRule, plannedText, rangeText } from "./ruleText";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./commission.module.css";

const SHOWN = 3;

/** `otherwise`: what to say when the place has nothing of its own. */
export default function RuleSummary({ rule, next, otherwise }: { rule: PlaceRule; next?: Rate["next"]; otherwise: string }) {
  const { rate, bands } = rule;
  return (
    <div className={styles.summary}>
      {!hasRule(rule) && <span className={ui.cellSecondary}>{otherwise}</span>}
      {bands.slice(0, SHOWN).map((band) => <span key={band.from} className={styles.line}><strong className={ui.num}>{percentText(band.rate)}</strong> {rangeText(band)}</span>)}
      {bands.length > SHOWN && <span className={ui.cellSecondary}>and {bands.length - SHOWN} more</span>}
      {rate !== null && <span className={styles.line}><strong className={ui.num}>{percentText(rate)}</strong> {bands.length ? "other prices" : rate === 0 ? "set to 0%: GreenFarm takes nothing" : "every price"}</span>}
      {next && <span className={styles.planned}><CalendarClockIcon aria-hidden="true" /> {plannedText(next)}</span>}
    </div>
  );
}
