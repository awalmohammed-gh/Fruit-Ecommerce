/**
 * SellerOrderActions (Phase 9): the fulfilment buttons for one order (confirm, mark packed, cancel), with a
 * confirmation before cancelling. Reusable on the seller orders list and the order page.
 * Props: slug (the business), order ({ _id, number, status }), size ("small" in tables), onChanged (after a change).
 * State: busy, confirmCancel. API: PATCH /api/vendors/:slug/orders/:id/status. Errors show as a toast.
 * Shows nothing when the status allows no seller action. The server checks orders:write, the owner, the allowed
 * status change and whether a rider already has the order; the buttons only mirror those rules.
 */
import { useState } from "react";
import { CheckIcon, LoaderCircleIcon, PackageCheckIcon, XIcon } from "lucide-react";
import { ConfirmDialog } from "../../components/admin/Modal";
import ui from "../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../components/toast/toast";
import { sellerApi, type SellerOrderAction } from "../../frontApisRoute/vendors";
import { actionLabel, sellerActions } from "./lib/orders";

interface Props {
  slug: string;
  order: { _id: string; number: string; status: string };
  size?: "small";
  onChanged: () => void;
}

export default function SellerOrderActions({ slug, order, size, onChanged }: Props) {
  const [busy, setBusy] = useState<SellerOrderAction | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const actions = sellerActions(order.status);
  if (!actions.length) return null;

  const run = async (status: SellerOrderAction) => {
    setBusy(status);
    try {
      await sellerApi.updateOrder(slug, order._id, status);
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
      <ConfirmDialog open={confirmCancel} busy={busy === "Cancelled"} onClose={() => setConfirmCancel(false)} onConfirm={() => void run("Cancelled")}
        title={`Cancel order #${order.number}?`} confirmLabel="Yes, cancel order"
        message="The customer is told the order was cancelled, and its items go back into your stock. This can't be undone." />
    </div>
  );
}
