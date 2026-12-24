/**
 * HistoryTotals: what the chosen period adds up to: the rider's earnings, how the deliveries ended, and the money taken
 * at the door. Module: pages/delivery/history; used by DeliveryHistory. Props: totals (null while loading), period (its name).
 * The numbers come from GET /api/delivery/history-totals; nothing is added up from the page's own list.
 */
import { Banknote, Smartphone } from "lucide-react";
import type { HistoryTotals as Totals } from "../../../frontApisRoute/delivery";
import { cedis } from "../../../utils/delivery";
import styles from "../DeliveryHistory.module.css";

export default function HistoryTotals({ totals, period }: { totals: Totals | null; period: string }) {
  const money = (amount: number | undefined) => (amount === undefined ? "–" : cedis(amount));
  const ends = [
    { tone: "done", label: "Delivered", count: totals?.delivered },
    { tone: "problem", label: "Failed", count: totals?.failed },
    { tone: "closed", label: "Not carried", count: totals?.closed },
  ];
  return (
    <aside className={styles.totals} aria-label={`Totals, ${period}`}>
      <div className={styles.earned}>
        <span>You earned</span>
        <strong>{money(totals?.earned)}</strong>
        <span>{period}</span>
      </div>
      <div className={styles.ends}>
        <h2>How they ended</h2>
        <div className={styles.bar} aria-hidden="true">
          {ends.map(({ tone, count }) => !!count && <i key={tone} data-tone={tone} style={{ flexGrow: count }} />)}
        </div>
        <dl>{ends.map(({ tone, label, count }) => <div key={tone}><dt data-tone={tone}>{label}</dt><dd>{count ?? "–"}</dd></div>)}</dl>
      </div>
      <div className={styles.taken}>
        <h2>Paid at the door</h2>
        <dl>
          <div><dt><Banknote aria-hidden="true" />Cash</dt><dd>{money(totals?.cash)}</dd></div>
          <div><dt><Smartphone aria-hidden="true" />Mobile money</dt><dd>{money(totals?.mobileMoney)}</dd></div>
        </dl>
      </div>
    </aside>
  );
}
