/**
 * PaymentsCard: "Where customers' money went", one bar with what customers paid split by who it belongs to.
 * Module: admin, finance. Props: data. State: the part under the pointer. No requests.
 */
import { useState } from "react";
import type { FinanceOverview } from "../../../../frontApisRoute/finance";
import { money, plural } from "../../lib/format";
import { paymentParts, shareText, type MoneyTone } from "../../lib/moneyOverview";
import InfoHeading from "./InfoHeading";
import PartsList from "./PartsList";
import styles from "./moneyOverview.module.css";

/** Narrower pieces of the bar have no room for their percentage; the list under it always has it. */
const ROOM_FOR_TEXT = 14;

export default function PaymentsCard({ data }: { data: FinanceOverview }) {
  const [active, setActive] = useState<MoneyTone | null>(null);
  const parts = paymentParts(data);
  return (
    <section className={`${styles.card} ${styles.chartCard}`}>
      <InfoHeading title="Where customers' money went" info="What customers paid in this period, by who it belongs to, before refunds. Only a part of it is GreenFarm's." />
      <p className={styles.cardText}>How the {money(data.collected)} customers paid is shared out.</p>
      <div className={styles.bar} aria-hidden="true" onPointerLeave={() => setActive(null)}>
        {parts.filter((part) => part.share > 0).map((part) => (
          <span key={part.tone} data-money={part.tone} className={active && active !== part.tone ? styles.arcFaded : undefined}
            style={{ flexGrow: part.share }} onPointerEnter={() => setActive(part.tone)}>
            {part.share >= ROOM_FOR_TEXT && shareText(part.share)}
          </span>
        ))}
      </div>
      <PartsList parts={parts} active={active} onActive={setActive} />
      <dl className={styles.footFigures}>
        <div><dt>Given back in {plural(data.refunds.count, "refund")}</dt><dd>{money(-data.refunds.total || 0)}</dd></div>
      </dl>
    </section>
  );
}
