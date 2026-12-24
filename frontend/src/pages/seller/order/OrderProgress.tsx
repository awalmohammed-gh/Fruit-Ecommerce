/**
 * "Order progress": the order's way from placed to delivered with the time of each step, and under it what to do next
 * with the buttons for it. Module: pages/seller/order. Parent: SellerOrderDetail.
 * Props: order, actions (SellerOrderActions, or null when this member can't change the order), preorders (the
 * Pre-orders page's address). On phones the line runs from top to bottom.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CheckIcon, RouteIcon, XIcon } from "lucide-react";
import { OrderStatusBadge } from "../../../components/admin/Badge";
import Panel from "../../../components/admin/Panel";
import type { SellerOrderDetail } from "../../../frontApisRoute/vendors";
import { expectedText } from "../../../utils/preorders";
import { date } from "../../admin/lib/format";
import pages from "../../admin/pages.module.css";
import { nextStep, reachedAt } from "../lib/orderPage";
import { progressSteps, sellerStatusLabel } from "../lib/orders";
import styles from "./order.module.css";

export default function OrderProgress({ order, actions, preorders }: { order: SellerOrderDetail; actions: ReactNode; preorders: string }) {
  const steps = progressSteps(order.status, order.fulfilment, order.timeline.map((entry) => entry.status));
  const { preorder } = order;
  const waiting = order.status === "Pre-ordered" && preorder;
  const moved = waiting && (waiting.agreedFrom !== waiting.expectedFrom || (waiting.agreedTo ?? null) !== (waiting.expectedTo ?? null));
  const next = nextStep(order, !!actions);
  return (
    <Panel icon={RouteIcon} className={`${styles.card} ${styles.progress}`} title="Order progress" description={order.fulfilment === "pickup" ? "The customer's own rider collects this order." : "Track the current status of this order."}
      actions={<OrderStatusBadge status={order.status} label={sellerStatusLabel(order.status)} />}>
      <ol className={styles.steps} aria-label="Order progress">
        {steps.map(({ key, label, state }) => {
          const at = state === "upcoming" ? null : reachedAt(order.timeline, key), cancelled = key === "Cancelled";
          return (
            <li key={key} data-state={state} data-cancelled={cancelled || undefined} aria-current={state === "current" ? "step" : undefined}>
              <span className={styles.stepDot} aria-hidden="true">{cancelled ? <XIcon /> : state !== "upcoming" && <CheckIcon />}</span>
              <strong>{label}</strong>
              <time dateTime={at ?? undefined}>{at ? date(at, true) : state === "upcoming" ? "Not yet" : ""}</time>
            </li>
          );
        })}
      </ol>
      {(next || waiting || order.status === "Cancelled") && <div className={styles.next}>
        <p>
          {next}
          {waiting && <>This pre-order is expected {expectedText(waiting)}.{moved && ` The customer first agreed to ${expectedText({ expectedFrom: waiting.agreedFrom, expectedTo: waiting.agreedTo })}.`} It is confirmed for you once you record its goods on the <Link to={preorders} className={pages.textLink}>Pre-orders page</Link>.</>}
          {order.status === "Cancelled" && <>This order was cancelled{order.cancelReason ? ` (${order.cancelReason.replace(/\.$/, "")}).` : "."}{(!preorder || preorder.readyAt) && " Its items went back into stock."}</>}
        </p>
        {actions}
      </div>}
    </Panel>
  );
}
