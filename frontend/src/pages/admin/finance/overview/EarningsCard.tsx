/**
 * EarningsCard: "How GreenFarm earns", a ring with GreenFarm's income split by where it came from. Module: admin, finance.
 * Props: data. State: the part under the pointer, named in the middle of the ring. No requests.
 */
import { useState } from "react";
import type { FinanceOverview } from "../../../../frontApisRoute/finance";
import { money } from "../../lib/format";
import { earningParts, isLongAmount, ringArcs, sumMoney, type MoneyTone } from "../../lib/moneyOverview";
import InfoHeading from "./InfoHeading";
import PartsList from "./PartsList";
import styles from "./moneyOverview.module.css";

/** The ring's radius in its 100 x 100 drawing. */
const RADIUS = 43;
/** The space between two pieces of the ring, in percent of the ring. */
const GAP = 0.8;

export default function EarningsCard({ data }: { data: FinanceOverview }) {
  const [active, setActive] = useState<MoneyTone | null>(null);
  const parts = earningParts(data);
  const arcs = ringArcs(parts);
  const gap = arcs.length > 1 ? GAP : 0;
  const shown = parts.find((part) => part.tone === active);
  const middle = money(shown ? shown.amount : data.income);
  const givenBack = sumMoney(data.ownGoods.refunded, data.commission.returned, data.delivery.refunded);

  return (
    <section className={`${styles.card} ${styles.chartCard}`}>
      <InfoHeading title="How GreenFarm earns" info="Orders delivered and paid in this period, and the boosts and adverts paid for in it. Refunds count on the day they were given." />
      <p className={styles.cardText}>Where the {money(data.income)} came from.</p>
      <div className={styles.earnings}>
        <div className={styles.ring}>
          {/* pathLength 100 makes one percent of the income one unit of the circle. */}
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle className={styles.ringTrack} cx="50" cy="50" r={RADIUS} />
            {arcs.map((arc) => (
              <circle key={arc.tone} data-money={arc.tone} className={`${styles.arc} ${active && active !== arc.tone ? styles.arcFaded : ""}`}
                cx="50" cy="50" r={RADIUS} pathLength={100} strokeDasharray={`${Math.max(arc.length - gap, 0.4)} 100`} strokeDashoffset={-arc.start}
                onPointerEnter={() => setActive(arc.tone)} onPointerLeave={() => setActive(null)} />
            ))}
          </svg>
          <p className={styles.ringMiddle}>
            <strong className={isLongAmount(middle) ? styles.middleLong : undefined}>{middle}</strong>
            <span>{shown ? shown.label : "Total income"}</span>
          </p>
        </div>
        <PartsList parts={parts} active={active} onActive={setActive} />
      </div>
      <dl className={styles.footFigures}>
        <div><dt>Taken off: riders' part of delivery</dt><dd>{money(-data.delivery.riders || 0)}</dd></div>
        <div><dt>Taken off: refunds and percentages given back</dt><dd>{money(-givenBack || 0)}</dd></div>
      </dl>
    </section>
  );
}
