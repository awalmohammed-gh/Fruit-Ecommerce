/**
 * The price ladder: what GreenFarm keeps as the price of one unit goes up, a step for each stretch of prices.
 * Module: admin, finance. A step's height is its percentage; its width means nothing, the prices are written below.
 * The table under it says the same in words, so screen readers skip this.
 */
import type { PlaceRule } from "../../../../frontApisRoute/finance";
import { percentText } from "../../../../utils/commission";
import { outsideRanges } from "../../../../utils/commissionRanges";
import { money } from "../../lib/format";
import styles from "./commission.module.css";

const short = (pesewas: number) => money(pesewas / 100).replace(/\.00$/, "");

export default function PriceLadder({ rule }: { rule: PlaceRule }) {
  const others = outsideRanges([{ from: "normal", ...rule }]).map(({ from, found }) => ({ from, rate: found.rate, other: true }));
  const steps = [...rule.bands.map(({ from, rate }) => ({ from, rate, other: false })), ...others].sort((a, b) => a.from - b.from);
  const highest = Math.max(...steps.map((step) => step.rate), 1);
  return (
    <div className={styles.ladder} aria-hidden="true">
      {steps.map((step) => (
        <div key={step.from} className={styles.step} data-other={step.other || undefined}>
          <strong>{percentText(step.rate)}</strong>
          <span className={styles.bar} style={{ height: `${Math.max(4, (step.rate / highest) * 72)}px` }} />
          <span className={styles.edge}>{short(step.from)}</span>
        </div>
      ))}
    </div>
  );
}
