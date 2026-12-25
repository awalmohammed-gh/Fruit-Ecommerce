/**
 * AssignPartnerModal: choose the delivery partner for an order. Module: pages/admin/components; used by the order and
 * delivery windows. Only approved partners who have activated their account are offered, with their transport,
 * current load and whether they must hand in cash first; such a rider gets it only with a written reason, which the
 * audit log keeps (security audit GF-07). How much cash it is shows only to people who look after the money. Props: order, currentPartnerId, onClose, onAssigned.
 * API: deliveryAdminApi.partners and adminOrdersApi.assign (needs delivery:write; the server checks the partner can take it).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { LoaderCircleIcon, TruckIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import Badge from "../../../components/admin/Badge";
import { EmptyState, ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { deliveryAdminApi } from "../../../frontApisRoute/delivery";
import { adminOrdersApi } from "../../../frontApisRoute/orders";
import type { Order } from "../../../types";
import { useResource } from "../../../hooks/useResource";
import { TRANSPORT_LABEL } from "../../../utils/delivery";
import { money, number } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

interface Props {
  order: { _id: string; number: string; shippingAddress: { city: string; region: string } };
  currentPartnerId?: string | null;
  onClose: () => void;
  onAssigned: (order: Order) => void;
}

// Only approved partners who have activated their account are offered; pending, rejected, suspended and not-yet-activated ones never appear here.
export default function AssignPartnerModal({ order, currentPartnerId, onClose, onAssigned }: Props) {
  const partners = useResource("available-partners", () => deliveryAdminApi.partners(true));
  const [selected, setSelected] = useState("");
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const list = partners.data?.partners ?? [];
  const destination = order.shippingAddress;
  const limit = partners.data?.cashLimit;
  const chosen = list.find((partner) => partner._id === selected);
  const needsReason = !!chosen?.atCashLimit && !reason.trim();

  const assign = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const result = await adminOrdersApi.assign(order._id, selected, notes.trim(), chosen?.atCashLimit ? reason.trim() : "");
      toast.success(result.message);
      onAssigned(result.order);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to assign the delivery"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} busy={busy} title={currentPartnerId ? "Reassign delivery" : "Assign delivery partner"}
      description={<>Order #{order.number} to {[destination.city, destination.region].filter(Boolean).join(", ")}</>}
      footer={
        <>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={assign} disabled={busy || !selected || needsReason}>
            {busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <TruckIcon aria-hidden="true" />} Assign Delivery
          </button>
        </>
      }>
      {partners.error && !partners.data ? <ErrorState message={partners.error} onRetry={partners.reload} />
        : !partners.data ? <LoadingState label="Loading delivery partners" />
        : !list.length ? (
          <EmptyState icon={TruckIcon} title="No partners available" text={<>Only approved, active partners can take deliveries. Review new applicants under <Link to="/admin/delivery/applications" onClick={onClose}>Delivery Applications</Link>.</>} />
        ) : (
          <div className={styles.stack16}>
            <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
              <legend className={ui.label} style={{ marginBottom: 8 }}>Choose a partner <span className={ui.optional}>· least busy first</span></legend>
              <div className={styles.choiceList}>
                {list.map((partner) => {
                  const current = partner._id === currentPartnerId;
                  return (
                    <label key={partner._id} className={styles.choice}>
                      <input type="radio" name="assign-partner" value={partner._id} checked={selected === partner._id} disabled={current} onChange={() => setSelected(partner._id)} />
                      <span className={styles.avatar} aria-hidden="true">{partner.fullName.charAt(0)}</span>
                      <span className={styles.choiceMain}>
                        <span className={ui.cellPrimary}>{partner.fullName}</span>
                        <span className={styles.choiceMeta}>
                          <span>{partner.phone}</span>
                          <span>{partner.city}, {partner.region}</span>
                          <span>{TRANSPORT_LABEL[partner.transportType]}</span>
                        </span>
                      </span>
                      <span className={styles.choiceAside}>
                        {current ? <Badge tone="neutral" dot={false}>Current partner</Badge>
                          : partner.region === destination.region ? <Badge tone="success" dot={false}>Same region</Badge> : null}
                        <span>{number(partner.activeDeliveries)} active {partner.activeDeliveries === 1 ? "delivery" : "deliveries"}</span>
                        {partner.atCashLimit ? <Badge tone="warning">{partner.cashHeld === null ? "Must hand in cash first" : `Holds ${money(partner.cashHeld)}`}</Badge>
                          : !!partner.cashHeld && <span>Holds {money(partner.cashHeld)}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {chosen?.atCashLimit && <Notice tone="warning">{chosen.fullName} {typeof chosen.cashHeld === "number" && typeof limit === "number"
              ? `already holds ${money(chosen.cashHeld)} in cash (your limit is ${money(limit)}).` : "is holding as much cash as a rider may."} Ask them to hand it in before this delivery.</Notice>}
            {chosen?.atCashLimit && <div className={ui.field}>
              <label className={ui.label} htmlFor="assign-cash-reason">Why give it to them anyway?</label>
              <textarea id="assign-cash-reason" className={ui.textarea} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} style={{ minHeight: 60 }}
                placeholder="e.g. The only rider in Tema today. They hand in after this trip." />
              <span className={ui.hint}>Kept in the audit log with your name.</span>
            </div>}
            <div className={ui.field}>
              <label className={ui.label} htmlFor="assign-notes">Delivery notes for the partner <span className={ui.optional}>optional</span></label>
              <textarea id="assign-notes" className={ui.textarea} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} style={{ minHeight: 72 }}
                placeholder="e.g. Fragile items. Call the customer before arriving." />
            </div>
          </div>
        )}
    </Modal>
  );
}
