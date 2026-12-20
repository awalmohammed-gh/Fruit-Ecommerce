/**
 * CompleteDeliveryDialog: staff finish a delivery when the customer can't give the rider their code (lost phone, page
 * won't open). Module: pages/admin/components; opened from OrderDetailsModal while a rider is out with the order.
 *
 * It asks staff to phone the customer first, then for the tick, how they paid and the reason, which is kept in the audit
 * log with their name. Cash counts as held by the rider. Props: order, onClose, onDone(order, message).
 * API: adminOrdersApi.complete (needs delivery:write; the server checks everything again).
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import { Notice } from "../../../components/admin/States";
import { adminOrdersApi } from "../../../frontApisRoute/orders";
import { riderPaymentsApi } from "../../../frontApisRoute/riderPayments";
import { useResource } from "../../../hooks/useResource";
import type { Order } from "../../../types";
import { cleanReference, isReference, type PaymentWay } from "../../../utils/doorPayment";
import { money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

export default function CompleteDeliveryDialog({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: (order: Order, message: string) => void }) {
  const [checked, setChecked] = useState(false);
  const [method, setMethod] = useState<PaymentWay | "">("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const settings = useResource("admin-rider-cash", riderPaymentsApi.cash).data?.settings;
  const ready = checked && reason.trim() && (method === "cash" || (method === "mobile-money" && isReference(reference)));
  const rider = order.deliveryPartner;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || !method || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await adminOrdersApi.complete(order._id, { reason: reason.trim(), itemsChecked: true, payment: method === "cash" ? { method } : { method, reference: cleanReference(reference) } });
      onDone(result.order, result.message);
    } catch (failure) {
      setError(errorMessage(failure, "Unable to complete this delivery"));
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} busy={busy} title={`Complete order #${order.number} without the code`} description="Only when the customer can't give the rider their code."
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Back</button>
        <button type="submit" form="complete-delivery" className={`${ui.button} ${ui.primary}`} disabled={!ready || busy}>{busy && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Delivered and paid</button>
      </>}>
      <form id="complete-delivery" onSubmit={save} className={styles.stack16}>
        <Notice tone="warning">Phone the customer first{order.customer.phone || order.shippingAddress.phone ? <>: <a href={`tel:${order.shippingAddress.phone || order.customer.phone}`}>{order.shippingAddress.phone || order.customer.phone}</a></> : ""}. Ask if the items are right and how they paid {money(order.total)}.</Notice>
        <label className={styles.choice}>
          <input type="checkbox" checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)} />
          <span className={styles.choiceMain}>The customer told me they have the items and checked them</span>
        </label>
        <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <legend className={ui.label} style={{ marginBottom: 8 }}>How did they pay?</legend>
          <div className={styles.choiceList}>
            <label className={styles.choice}>
              <input type="radio" name="complete-payment" checked={method === "cash"} disabled={busy} onChange={() => setMethod("cash")} />
              <span className={styles.choiceMain}><span className={ui.cellPrimary}>Cash</span><span className={ui.cellSecondary}>{rider ? `${rider.fullName} has to hand it in` : "The rider has to hand it in"}</span></span>
            </label>
            {settings?.momoNumber && <label className={styles.choice}>
              <input type="radio" name="complete-payment" checked={method === "mobile-money"} disabled={busy} onChange={() => setMethod("mobile-money")} />
              <span className={styles.choiceMain}><span className={ui.cellPrimary}>Mobile money</span><span className={ui.cellSecondary}>To GreenFarm's number, {settings.momoNumber}</span></span>
            </label>}
          </div>
        </fieldset>
        {method === "mobile-money" && <div className={ui.field}>
          <label className={ui.label} htmlFor="complete-reference">Transaction ID</label>
          <input id="complete-reference" className={`${ui.input} ${ui.mono}`} value={reference} maxLength={60} autoComplete="off" disabled={busy} onChange={(event) => setReference(event.target.value)} placeholder="e.g. 12345678901" />
        </div>}
        <div className={ui.field}>
          <label className={ui.label} htmlFor="complete-reason">Why is there no code?</label>
          <textarea id="complete-reason" className={ui.textarea} rows={2} maxLength={300} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Her phone is off. Confirmed on her sister's phone." />
          <span className={ui.hint}>Saved in the audit log with your name. The customer doesn't see it.</span>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
