/**
 * The admin's order window: status, payment, delivery attempts, assigning a rider and handing over to the
 * customer's own rider. Phase 11: an order sold by an independent seller shows the seller and "Collect from" (the
 * seller's pickup location, from the admin order API), so the rider can be told where to go.
 * Phase 12: the status menu lists only what the server says staff may choose next (order.statusOptions: forward one
 * step, or cancel; never backwards). Until the full order has loaded the menu shows the current status and is
 * disabled. The server checks every change again.
 * Each duty has its own part: Orders changes the status, Delivery gives it to a rider, hands it over and completes it,
 * Finance sees where the money is. Delivery loads the order from its own address (deliveryAdminApi.order). The Super Admin
 * has all of it. The server leaves the rest out and refuses it too (backend/services/staffOrders.ts).
 * Payment at the door: says how the order was paid, and while a rider is out with it staff can complete it without the
 * customer's code (CompleteDeliveryDialog).
 * Phase 15: choosing Cancelled asks first in the admin ConfirmDialog (instead of the browser's confirm box), and the
 * order's details are scoped to this order.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import toast, { errorMessage } from "../../../components/toast/toast";
import { BellRingIcon, PackageCheckIcon, PhoneIcon, RepeatIcon, TruckIcon } from "lucide-react";
import Modal, { ConfirmDialog } from "../../../components/admin/Modal";
import Thumb from "../../../components/admin/Thumb";
import { DeliveryStatusBadge, OrderStatusBadge, PaymentBadge } from "../../../components/admin/Badge";
import { Notice } from "../../../components/admin/States";
import type { Order, OrderStatus } from "../../../types";
import { deliveryAdminApi } from "../../../frontApisRoute/delivery";
import { adminOrdersApi } from "../../../frontApisRoute/orders";
import { useResource } from "../../../hooks/useResource";
import { BEFORE_RIDER, READY_FOR_COLLECTION, READY_FOR_DELIVERY } from "../lib/orders";
import { TRANSPORT_LABEL, orderStatusLabel } from "../../../utils/delivery";
import { expectedText } from "../../../utils/preorders";
import { date, money } from "../lib/format";
import AssignPartnerModal from "./AssignPartnerModal";
import CompleteDeliveryDialog from "./CompleteDeliveryDialog";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { adminCan } from "../../../frontApisRoute/auth";
import { paymentText } from "../../../utils/doorPayment";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

interface OrderDetailsModalProps {
  order: Order;
  onClose: () => void;
  onChange: (order: Order) => void;
}

const FINAL: OrderStatus[] = ["Delivered", "Cancelled"];

export default function OrderDetailsModal({ order: initial, onClose, onChange }: OrderDetailsModalProps) {
  // List rows don't carry the delivery attempts, so load the full order.
  const [version, setVersion] = useState(0);
  const { admin } = useAdminAuth();
  const canOrders = adminCan(admin, "orders:read", "orders:write"), canChange = adminCan(admin, "orders:write");
  const canFollow = adminCan(admin, "delivery:read", "delivery:write"), canDeliver = adminCan(admin, "delivery:write");
  const canMoney = adminCan(admin, "finance:read", "finance:write");
  const detail = useResource(`admin-order:${initial._id}:${version}`, () => (canOrders ? adminOrdersApi.get(initial._id) : deliveryAdminApi.order(initial._id)), initial._id);
  const order = detail.data?.order ?? initial;
  const [busy, setBusy] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [tellingNoRider, setTellingNoRider] = useState(false);
  const [noRiderNote, setNoRiderNote] = useState("");
  const [pickupCode, setPickupCode] = useState("");
  const locked = FINAL.includes(order.status);
  const address = order.shippingAddress;
  const partner = order.deliveryPartner;
  // The customer's own rider is collecting the order: no GreenFarm rider, and handing over needs their pickup code.
  const pickup = order.fulfilment === "pickup" ? order.pickup : null;
  const canAssign = canDeliver && !locked && !pickup && READY_FOR_DELIVERY.includes(order.status);
  const canTellNoRider = canDeliver && !locked && !pickup && !partner && BEFORE_RIDER.includes(order.status);
  const canHandOver = canDeliver && !!pickup && READY_FOR_COLLECTION.includes(order.status);
  const attemptFailed = !partner && (order.deliveryStatus === "Failed Delivery" || order.deliveryStatus === "Declined");
  const lastAttempt = order.assignments?.[order.assignments.length - 1];
  // The server lists the allowed next steps (forward one step or cancel); list rows don't carry them, so wait for detail.
  const statusOptions = order.statusOptions ?? [order.status];
  const choosable = statusOptions.length > 1;

  const waiting = order.status === "Pre-ordered" && !!order.preorder;

  const updated = (next: Order) => { setVersion((value) => value + 1); onChange(next); };

  // Cancelling can't be undone, so it waits in a ConfirmDialog; every other step applies at once.
  const changeStatus = (status: OrderStatus) => {
    if (status === order.status) return;
    if (status === "Cancelled") setConfirmingCancel(true);
    else void applyStatus(status);
  };
  const applyStatus = async (status: OrderStatus) => {
    setBusy(true);
    try {
      const result = await adminOrdersApi.setStatus(order._id, status);
      updated(result.order);
      toast.success(result.message);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to update the order"));
    } finally {
      setBusy(false);
      setConfirmingCancel(false);
    }
  };

  const tellNoRider = async () => {
    setBusy(true);
    try {
      const result = await adminOrdersApi.noRider(order._id, noRiderNote.trim());
      updated(result.order);
      setTellingNoRider(false);
      setNoRiderNote("");
      toast.success(result.message);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to tell the customer"));
    } finally {
      setBusy(false);
    }
  };
  const handOver = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await adminOrdersApi.handOver(order._id, pickupCode);
      updated(result.order);
      setPickupCode("");
      toast.success(result.message);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to hand over the order"));
    } finally {
      setBusy(false);
    }
  };

  if (assigning) {
    return <AssignPartnerModal order={order} currentPartnerId={partner?._id} onClose={() => setAssigning(false)} onAssigned={(next) => { setAssigning(false); updated(next); }} />;
  }

  if (completing) {
    return <CompleteDeliveryDialog order={order} onClose={() => setCompleting(false)} onDone={(next, message) => { setCompleting(false); updated(next); toast.success(message); }} />;
  }

  return (
    <>
    <Modal open wide onClose={onClose} busy={busy} title={`Order #${order.number}`} description={`Placed ${date(order.createdAt, true)}`}
      footer={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Close</button>}>
      <div className={styles.stack20}>
        <div className={styles.badgeRow}>
          <OrderStatusBadge status={orderStatusLabel(order)} />
          <PaymentBadge paid={order.isPaid} />
          {order.deliveryStatus && <DeliveryStatusBadge status={order.deliveryStatus} />}
          <span className={ui.hint}>{paymentText(order)}{order.paidAt ? ` · paid ${date(order.paidAt, true)}` : ""}</span>
        </div>
        {order.payment && !canMoney && order.payment.reference && <p className={ui.hint}>Transaction ID {order.payment.reference}</p>}
        {order.payment && canMoney && <p className={ui.hint}>
          {order.payment.method === "cash" ? order.payment.handIn ? "The rider handed in this cash." : "The rider still has to hand in this cash."
            : `Transaction ID ${order.payment.reference}: ${{ pending: "not checked yet", confirmed: "money received", problem: "money not found" }[order.payment.check?.state ?? "pending"]}.`}
          {" "}<Link to={`/admin/delivery/cash${order.payment.method === "cash" ? "" : "?tab=mobile-money"}`} className={styles.textLink}>Rider payments</Link>
        </p>}
        {order.payment?.withoutCode && <Notice tone="info">Completed without the customer's code by {order.payment.withoutCode.by}: {order.payment.withoutCode.reason}</Notice>}
        {order.cancelReason && <p className={ui.hint}>Cancellation reason: {order.cancelReason}</p>}
        {waiting && <Notice tone="info">
          A pre-order, expected {expectedText(order.preorder!)}.{order.preorder!.changes?.length ? ` First agreed: ${expectedText({ expectedFrom: order.preorder!.agreedFrom, expectedTo: order.preorder!.agreedTo })}.` : ""} It is confirmed once its goods are recorded on the Pre-orders page.
        </Notice>}
        {attemptFailed && !locked && !pickup && (
          <Notice tone="error">
            {order.deliveryStatus === "Declined" ? "The delivery partner declined this delivery" : "The last delivery attempt failed"}
            {lastAttempt?.failureReason ? ` (${lastAttempt.failureReason})` : ""}. {canDeliver ? "Assign a partner to try again." : "The delivery team has to give it to another rider."}
          </Notice>
        )}

        <div className={styles.detailGrid}>
          <div className={styles.detailBlock}>
            <h3>Customer</h3>
            <p className={ui.cellPrimary}>{order.customer.name}</p>
            <p className={ui.cellSecondary}>{[order.customer.email, order.customer.phone].filter(Boolean).join(" · ")}</p>
          </div>
          <div className={styles.detailBlock}>
            <h3>{pickup ? "Customer's address" : "Deliver to"}</h3>
            {order.deliveryInstructions && <p className={ui.cellSecondary}>Delivery instructions: {order.deliveryInstructions}</p>}
            <p className={ui.cellPrimary}>{address.label} · {address.fullName}</p>
            <p className={ui.cellSecondary}>{[address.addressLine1, address.addressLine2, address.city, address.region].filter(Boolean).join(", ")}</p>
            <p className={ui.cellSecondary}>{address.phone}{address.digitalAddress ? ` · ${address.digitalAddress}` : ""}{address.landmark ? ` · Near ${address.landmark}` : ""}</p>
          </div>
          {order.pickupFrom && <div className={styles.detailBlock}>
            <h3>Collect from</h3>
            <p className={ui.cellPrimary}>{order.pickupFrom.name}</p>
            <p className={ui.cellSecondary}>{[order.pickupFrom.address, order.pickupFrom.city, order.pickupFrom.region].filter(Boolean).join(", ") || "No pickup address on file"}</p>
            <p className={ui.cellSecondary}>{[order.pickupFrom.phone, order.pickupFrom.digitalAddress].filter(Boolean).join(" · ")}</p>
            {order.pickupFrom.directions && <p className={ui.cellSecondary}>{order.pickupFrom.directions}</p>}
          </div>}
        </div>

        <div className={ui.panel}>
          <table className={`${ui.table} ${styles.orderItems}`}>
            <caption className="sr-only">Items in this order</caption>
            <thead><tr><th scope="col">Item</th><th scope="col" className={ui.alignRight}>Qty</th><th scope="col" className={ui.alignRight}>Total</th></tr></thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={`${item.product}:${item.variant ?? ""}`}>
                  <td><div className={ui.productCell}><Thumb src={item.image} size={36} /><div className={ui.cellStack}><span className={ui.cellPrimary}>{item.name}</span><span className={ui.cellSecondary}>{money(item.price)} · {item.unit}</span></div></div></td>
                  <td className={`${ui.alignRight} ${ui.num}`}>{item.quantity}</td>
                  <td className={`${ui.alignRight} ${ui.num}`}>{money(item.price * item.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className={styles.totals}>
            <div><dt>Subtotal</dt><dd>{money(order.subtotal)}</dd></div>
            <div><dt>Delivery</dt><dd>{order.deliveryFee ? money(order.deliveryFee) : "Free"}</dd></div>
            {order.tax > 0 && <div><dt>Tax</dt><dd>{money(order.tax)}</dd></div>}
            <div className={styles.totalRow}><dt>Total</dt><dd>{money(order.total)}</dd></div>
            {!!order.refunded && <div><dt>Refunded</dt><dd>{money(order.refunded)}</dd></div>}
          </dl>
          {order.status === "Delivered" && order.isPaid && adminCan(admin, "finance:write") && <Link className={styles.panelFooterLink} to={`/admin/finance/refunds?order=${order.number}`}>Give the customer a refund</Link>}
        </div>

        <div className={canChange ? styles.detailGrid : undefined}>
          {canChange && <div className={ui.field}>
            <label className={ui.label} htmlFor="order-status">Order status</label>
            <select id="order-status" className={ui.select} value={order.status} disabled={locked || busy || !choosable} onChange={(event) => changeStatus(event.target.value as OrderStatus)}>
              {statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
            <span className={ui.hint}>{locked ? `${order.status} orders can't change.` : "Orders move forward one step at a time. Assigned, Out for Delivery and Delivered update automatically as the delivery partner works."}</span>
          </div>}
          {pickup ? (
          <div className={ui.field}>
            <span className={ui.label}>Customer's own rider</span>
            <div className={styles.inlineStatus}>
              <span className={styles.avatar} aria-hidden="true">{pickup.riderName.charAt(0)}</span>
              <span className={ui.cellStack}>
                <span className={ui.cellPrimary}>{pickup.riderName}</span>
                <span className={ui.cellSecondary}><a href={`tel:${pickup.riderPhone}`}>{pickup.riderPhone}</a> · told GreenFarm {date(pickup.requestedAt, true)}</span>
              </span>
            </div>
            {canHandOver ? (
              <form onSubmit={handOver} className={ui.field}>
                <label className={ui.label} htmlFor="pickup-code">Pickup code from the rider</label>
                <input id="pickup-code" className={`${ui.input} ${ui.mono}`} inputMode="numeric" autoComplete="off" maxLength={9} required value={pickupCode} disabled={busy}
                  onChange={(event) => setPickupCode(event.target.value)} placeholder="6 digits" />
                <span className={ui.hint}>The rider gives order #{order.number} and the code from the customer's order page. Collect {money(order.total)} in cash at the counter.</span>
                <div>
                  <button type="submit" className={`${ui.button} ${ui.primary} ${ui.small}`} disabled={busy || !pickupCode.trim()}>
                    <PackageCheckIcon aria-hidden="true" /> Hand over order
                  </button>
                </div>
              </form>
            ) : (
              <span className={ui.hint}>{order.status === "Order Placed" ? "Confirm the order before the rider can collect it." : order.status === "Delivered" ? "Collected." : order.status === "Cancelled" || canDeliver ? "Not collected." : "The delivery team hands it over when the rider comes."}</span>
            )}
          </div>
          ) : (
          <div className={ui.field}>
            <span className={ui.label}>Delivery partner</span>
            {partner ? (
              <div className={styles.inlineStatus}>
                <span className={styles.avatar} aria-hidden="true">{partner.fullName.charAt(0)}</span>
                <span className={ui.cellStack}>
                  <span className={ui.cellPrimary}>{partner.fullName}</span>
                  <span className={ui.cellSecondary}>{partner.phone} · {TRANSPORT_LABEL[partner.transportType]}</span>
                </span>
              </div>
            ) : <span className={ui.hint}>{waiting ? "Needed once the goods are here." : order.status === "Order Placed" ? "Confirm the order before assigning a delivery partner." : locked ? "No partner." : canDeliver ? "Not assigned yet." : "Not assigned yet. The delivery team chooses the rider."}</span>}
            {canAssign && (
              <div>
                <button type="button" className={`${ui.button} ${partner ? ui.secondary : ui.primary} ${ui.small}`} onClick={() => setAssigning(true)} disabled={busy}>
                  {partner ? <><RepeatIcon aria-hidden="true" /> Reassign delivery</> : <><TruckIcon aria-hidden="true" /> Assign Delivery Partner</>}
                </button>
              </div>
            )}
            {order.status === "Out for Delivery" && partner && canDeliver && (
              <div className={ui.field}>
                <div><button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setCompleting(true)} disabled={busy}>
                  <PhoneIcon aria-hidden="true" /> Customer can't give the code
                </button></div>
                <span className={ui.hint}>Phone the customer, then complete the delivery here.</span>
              </div>
            )}
            {order.riderNotice && !partner && !locked && (
              <span className={ui.hint}>
                Customer told no rider is free ({date(order.riderNotice.at, true)}){order.riderNotice.note ? `: "${order.riderNotice.note}"` : ""}. They can wait or send their own rider.
              </span>
            )}
            {canTellNoRider && !tellingNoRider && (
              <div>
                <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setTellingNoRider(true)} disabled={busy}>
                  <BellRingIcon aria-hidden="true" /> {order.riderNotice ? "Tell the customer again" : "No rider available"}
                </button>
              </div>
            )}
            {tellingNoRider && (
              <div className={ui.field}>
                <label className={ui.label} htmlFor="no-rider-note">Note for the customer <span className={ui.optional}>(optional)</span></label>
                <textarea id="no-rider-note" className={ui.textarea} rows={2} maxLength={300} value={noRiderNote} disabled={busy}
                  onChange={(event) => setNoRiderNote(event.target.value)} placeholder="e.g. Riders are back after 4 pm." />
                <span className={ui.hint}>The customer gets a notification and an email saying no rider is free yet, and can choose to send their own rider.</span>
                <div className={ui.actions}>
                  <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={tellNoRider} disabled={busy}>Tell the customer</button>
                  <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setTellingNoRider(false)} disabled={busy}>Cancel</button>
                </div>
              </div>
            )}
          </div>
          )}
        </div>

        {!!order.assignments?.length && (
          <div>
            <h3 className={styles.subheading}>Delivery attempts</h3>
            <ol className={styles.attempts}>
              {order.assignments.map((attempt, index) => (
                <li key={attempt._id} className={styles.attempt}>
                  <span className={ui.cellStack}>
                    <span className={ui.cellPrimary}>{index + 1}. {attempt.deliveryPartner?.fullName ?? "Unknown partner"}</span>
                    <span className={ui.cellSecondary}>Assigned {date(attempt.assignedAt, true)}{attempt.failureReason ? ` · ${attempt.failureReason}` : ""}</span>
                  </span>
                  <DeliveryStatusBadge status={attempt.status} />
                </li>
              ))}
            </ol>
            {canFollow && <Link to={`/admin/delivery/assignments?status=all&q=${order.number}`} className={styles.textLink} style={{ marginTop: 10 }}>Track in Delivery Assignments</Link>}
          </div>
        )}

        {order.statusHistory.length > 0 && (
          <div>
            <h3 className={styles.subheading}>Order timeline</h3>
            <ol className={styles.timeline}>
              {[...order.statusHistory].reverse().map((entry, index) => (
                <li key={`${entry.timestamp}-${index}`}>
                  <span className={ui.cellPrimary}>{entry.status}</span>
                  <span className={ui.cellSecondary}>{entry.note} · {date(entry.timestamp, true)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </Modal>
    <ConfirmDialog open={confirmingCancel} title={`Cancel order #${order.number}?`}
      message={waiting ? "The customer is told it was cancelled. This can't be undone." : `Its items go back into stock${partner ? ` and ${partner.fullName}'s delivery is closed` : ""}. This can't be undone.`}
      confirmLabel="Cancel order" busy={busy} onConfirm={() => { void applyStatus("Cancelled"); }} onClose={() => setConfirmingCancel(false)} />
    </>
  );
}
