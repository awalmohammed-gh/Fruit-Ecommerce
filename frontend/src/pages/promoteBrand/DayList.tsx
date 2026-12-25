/**
 * DayList: every day of an advert with how often it was seen and opened, newest first or most seen first.
 * Module: promoteBrand. Used by BrandResults.tsx, under the chart. Props: days. State: the order.
 */
import { useState } from "react";
import { bestDay, type ResultDay } from "../../utils/brandResults";
import styles from "./BrandResults.module.css";

const ORDERS = [["newest", "Newest first"], ["most", "Most seen first"]] as const;

export default function DayList({ days }: { days: ResultDay[] }) {
  const [order, setOrder] = useState<(typeof ORDERS)[number][0]>("newest");
  const best = bestDay(days), newest = [...days].reverse();
  const rows = order === "newest" ? newest : newest.sort((one, two) => two.views - one.views);
  return (
    <section className={styles.card} aria-labelledby="every-day">
      <div className={styles.cardHead}>
        <h2 id="every-day">Every day</h2>
        <div className={styles.orders} role="group" aria-label="Order of the days">
          {ORDERS.map(([value, label]) => <button key={value} type="button" aria-pressed={order === value} onClick={() => setOrder(value)}>{label}</button>)}
        </div>
      </div>
      <div className={styles.dayScroll} tabIndex={0} role="region" aria-label="Every day with its numbers">
        <table className={styles.days}>
          <thead><tr><th scope="col">Day</th><th scope="col">Seen</th><th scope="col">Opened</th></tr></thead>
          <tbody>
            {rows.map((day) => (
              <tr key={day.key}>
                <th scope="row">{day.name}{day.today && <span className={styles.tag}>Today, so far</span>}{day === best && <span className={`${styles.tag} ${styles.bestTag}`}>Best day</span>}</th>
                <td>{day.views.toLocaleString("en-GH")}</td><td>{day.clicks.toLocaleString("en-GH")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
