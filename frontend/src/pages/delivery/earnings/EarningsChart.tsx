/**
 * EarningsChart: what the rider earned each day or month, as bars. Module: pages/delivery/earnings; used by
 * DeliveryEarnings. Props: bars (utils/riderEarnings.ts earningBars).
 * Each bar can be pointed at, tapped or reached with the keyboard; the line above the chart then says its day, orders and
 * amount. Until then it says the best one. The same numbers stand in the list below the chart.
 */
import { useState } from "react";
import { cedis } from "../../../utils/delivery";
import { chartTop, orderCount, type EarningBar } from "../../../utils/riderEarnings";
import styles from "../DeliveryEarnings.module.css";

export default function EarningsChart({ bars }: { bars: EarningBar[] }) {
  const [pointed, setPointed] = useState<string | null>(null);
  const best = bars.reduce((most, bar) => (bar.earned > most.earned ? bar : most));
  const shown = bars.find(({ from }) => from === pointed) ?? best;
  const top = chartTop(best.earned);
  // 30 days: every fifth has its number under it, counted back from today.
  const labelled = (index: number) => bars.length <= 12 || (bars.length - 1 - index) % 5 === 0;
  return (
    <figure className={styles.chart}>
      <figcaption>
        {shown.earned || pointed ? <><span>{shown === best && !pointed ? "Best: " : ""}{shown.name}</span><strong>{cedis(shown.earned)}</strong><span>{orderCount(shown.delivered)}</span></>
          : <span>Nothing earned in this period.</span>}
      </figcaption>
      <div className={styles.plot} onPointerLeave={() => setPointed(null)}>
        {[1, 0.5, 0].map((part) => <span key={part} className={styles.gridLine} style={{ bottom: `${part * 100}%` }} aria-hidden="true">{top * part}</span>)}
        <div className={styles.bars} data-many={bars.length > 12 || undefined} data-months={bars.length === 12 || undefined}>
          {bars.map((bar, index) => (
            <button key={bar.from} type="button" data-on={(shown === bar && bar.earned > 0) || undefined} aria-label={`${bar.name}: ${cedis(bar.earned)}, ${orderCount(bar.delivered)}`}
              onPointerEnter={() => setPointed(bar.from)} onFocus={() => setPointed(bar.from)} onBlur={() => setPointed(null)} onClick={() => setPointed(bar.from)}>
              <i style={{ height: `${(bar.earned / top) * 100}%` }} />
              <span aria-hidden="true">{labelled(index) ? bar.short : ""}</span>
            </button>
          ))}
        </div>
      </div>
    </figure>
  );
}
