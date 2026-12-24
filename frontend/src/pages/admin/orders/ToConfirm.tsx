/**
 * ToConfirm: the amber strip of the admin Orders page, shown while orders wait to be confirmed. Module:
 * pages/admin/orders. Props: waiting (the server's count, the oldest one and when unconfirmed orders cancel by
 * themselves), onOpen (one order: opens it; several: shows them all).
 */
import { ArrowRightIcon, TriangleAlertIcon } from "lucide-react";
import type { OrdersOverview } from "../../../frontApisRoute/orders";
import { number, plural } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "./orders.module.css";

export default function ToConfirm({ waiting: { count, oldest, cancelledAfterHours }, onOpen }: { waiting: OrdersOverview["unconfirmed"]; onOpen: () => void }) {
  if (!count || !oldest) return null;
  return (
    <section className={styles.strip} aria-label="Orders requiring attention">
      <TriangleAlertIcon aria-hidden="true" />
      <h2>Orders Requiring Attention ({number(count)})</h2>
      <p>
        {plural(count, "order")} {count === 1 ? "is" : "are"} waiting to be confirmed. Unconfirmed orders are cancelled after {cancelledAfterHours} hours.
      </p>
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onOpen}>{count === 1 ? "View Order" : "View Orders"} <ArrowRightIcon aria-hidden="true" /></button>
    </section>
  );
}
