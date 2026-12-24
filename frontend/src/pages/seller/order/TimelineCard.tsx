/**
 * "Order timeline": everything that happened to the order, newest first, with a sentence for each. The three newest show
 * first; a button opens the rest. Module: pages/seller/order. Parent: SellerOrderDetail. Props: order. State: all.
 */
import { useState } from "react";
import { CheckIcon, ChevronDownIcon, ClockIcon, XIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import type { SellerOrderDetail } from "../../../frontApisRoute/vendors";
import { date } from "../../admin/lib/format";
import { timelineText } from "../lib/orderPage";
import styles from "./order.module.css";

const FIRST = 3;

export default function TimelineCard({ order: { timeline, fulfilment } }: { order: SellerOrderDetail }) {
  const [all, setAll] = useState(false);
  const entries = timeline.map((entry, index) => ({ ...entry, ...timelineText(timeline, index, fulfilment) })).reverse();
  return (
    <Panel icon={ClockIcon} className={styles.card} title="Order timeline">
      <ol className={styles.timeline} id="order-timeline">
        {(all ? entries : entries.slice(0, FIRST)).map((entry, index) => (
          <li key={`${entry.at}-${index}`} data-cancelled={entry.status === "Cancelled" || undefined}>
            <span aria-hidden="true">{entry.status === "Cancelled" ? <XIcon /> : <CheckIcon />}</span>
            <p><strong>{entry.title}</strong>{entry.text}</p>
            <time dateTime={entry.at}>{date(entry.at, true)}</time>
          </li>
        ))}
      </ol>
      {entries.length > FIRST && <button type="button" className={`${ui.button} ${ui.secondary} ${styles.more}`} aria-expanded={all} aria-controls="order-timeline" onClick={() => setAll(!all)}>
        {all ? "Show less" : "View full timeline"} <ChevronDownIcon aria-hidden="true" />
      </button>}
    </Panel>
  );
}
