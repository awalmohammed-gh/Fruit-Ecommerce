/**
 * SellerOrderActions (Phase 9): the fulfilment buttons for one order (confirm, mark packed, cancel), with a
 * confirmation before cancelling. Reusable on the seller orders list and the order page.
 * Props: slug (the business), order ({ _id, number, status }), size ("small" in tables), onChanged (after a change).
 * State: busy, confirmCancel. API: PATCH /api/vendors/:slug/orders/:id/status. Errors show as a toast.
 * Cancelling a pre-order asks why, because the customer is told; nothing goes back into stock, as nothing had come.
 * Shows nothing when the status allows no seller action. The server checks orders:write, the owner, the allowed
 * status change and whether a rider already has the order; the buttons only mirror those rules.
 */
import { useState } from "react";
import { CheckIcon, LoaderCircleIcon, PackageCheckIcon, XIcon } from "lucide-react";
import Modal, { ConfirmDialog } from "../../components/admin/Modal";
import ui from "../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../components/toast/toast";
import { sellerApi, type PreorderCancelReason, type SellerOrderAction } from "../../frontApisRoute/vendors";
import { actionLabel, cancelReasons, sellerActions } from "./lib/orders";

interface Props {
  slug: string;
  order: { _id: string; number: string; status: string };
  size?: "small";
  onChanged: () => void;
}

export default function SellerOrderActions({ slug, order, size, onChanged }: Props) {
  const [busy, setBusy] = useState<SellerOrderAction | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [reason, setReason] = useState<PreorderCancelReason | "">("");
  const waiting = order.status === "Pre-ordered";
  const actions = sellerActions(order.status);
  if (!actions.length) return null;

  const run = async (status: SellerOrderAction) => {
    setBusy(status);
    try {
      await sellerApi.updateOrder(slug, order._id, status, waiting && reason ? reason : undefined);
      toast.success(status === "Cancelled" ? `Order #${order.number} cancelled` : `Order #${order.number} ${status.toLowerCase()}`);
      setConfirmCancel(false);
      onChanged();
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to update the order"));
    } finally { setBusy(null); }
  };
  const small = size === "small" ? ui.small : "";

  return (
    <div className={ui.actions}>
      {actions.filter(action => action !== "Cancelled").map(action => (
        <button key={action} type="button" className={`${ui.button} ${ui.primary} ${small}`} disabled={!!busy} onClick={() => void run(action)}>
          {busy === action ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : action === "Confirmed" ? <CheckIcon aria-hidden="true" /> : <PackageCheckIcon aria-hidden="true" />}
          {actionLabel[action]}
        </button>
      ))}
      <button type="button" className={`${ui.button} ${ui.ghost} ${small}`} disabled={!!busy} onClick={() => setConfirmCancel(true)}>
        <XIcon aria-hidden="true" /> Cancel order
      </button>
      {waiting ? (
        <Modal open={confirmCancel} busy={!!busy} onClose={() => setConfirmCancel(false)} title={`Cancel pre-order #${order.number}?`}
          description="The customer is told, with the reason you choose. This can't be undone."
          footer={
            <>
              <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setConfirmCancel(false)} disabled={!!busy}>Keep it</button>
              <button type="button" className={`${ui.button} ${ui.danger}`} onClick={() => void run("Cancelled")} disabled={!!busy || !reason}>
                {busy && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Cancel pre-order
              </button>
            </>
          }>
          <div className={ui.field}>
            <label className={ui.label} htmlFor={`cancel-reason-${order._id}`}>Why can't you supply it?</label>
            <select id={`cancel-reason-${order._id}`} className={ui.select} value={reason} disabled={!!busy} onChange={event => setReason(event.target.value as PreorderCancelReason | "")}>
              <option value="">Choose a reason</option>
              {cancelReasons.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
        </Modal>
      ) : <ConfirmDialog open={confirmCancel} busy={busy === "Cancelled"} onClose={() => setConfirmCancel(false)} onConfirm={() => void run("Cancelled")}
        title={`Cancel order #${order.number}?`} confirmLabel="Yes, cancel order"
        message="The customer is told the order was cancelled, and its items go back into your stock. This can't be undone." />}
    </div>
  );
}
