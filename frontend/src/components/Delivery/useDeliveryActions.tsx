/**
 * useDeliveryActions: everything a delivery partner can do to a delivery, shared by the dashboard, the deliveries list
 * and the delivery details page. Module: components/Delivery.
 *
 * next() runs the one step that fits the current status; delivering (DeliverDialog: items, payment, then the code),
 * declining and a failed attempt ask first in a PortalDialog. Render `dialogs` once on the page.
 * arrive() tells the customer the rider is at the door, so they can pay by mobile money on their order page;
 * checkPayment() asks whether that money has arrived.
 * API: deliveryApi.advance, arrived, momoCheck, deliver, decline and fail. The server checks that the delivery is the
 * partner's own and that the step is allowed.
 */
import { useState } from "react";
import toast, { errorMessage } from "../toast/toast";
import DeliverDialog from "./DeliverDialog";
import PortalDialog from "./PortalDialog";
import { inputClass } from "./ApplicationForm";
import { deliveryApi, FAILURE_REASONS, type FailureReason, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { NEXT_ACTION } from "../../utils/delivery";

type Dialog = { kind: "deliver" | "decline" | "fail"; delivery: PartnerDelivery } | null;
const STEP_DONE = { Accepted: "Delivery accepted", "Picked Up": "Marked as picked up", "On The Way": "Delivery started" } as const;

/**
 * Everything a partner can do to a delivery, shared by the dashboard, the deliveries list and the details page.
 * `next` runs the one step that fits the current status; delivering, declining and failing ask first.
 * Render `dialogs` once on the page.
 */
export function useDeliveryActions(onChanged: () => void) {
  const [working, setWorking] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reason, setReason] = useState<FailureReason | "">("");
  const [note, setNote] = useState("");

  const close = () => { setDialog(null); setReason(""); setNote(""); };
  const run = async (delivery: PartnerDelivery, work: () => Promise<unknown>, done: string) => {
    setWorking(delivery._id);
    try {
      await work();
      toast.success(done, { duration: 2500 });
      close();
      onChanged();
      return true;
    } catch (error) {
      toast.error(errorMessage(error, "Unable to update the delivery"));
      return false;
    } finally {
      setWorking(null);
    }
  };

  const next = (delivery: PartnerDelivery) => {
    const action = NEXT_ACTION[delivery.status];
    if (!action) return;
    if (action.next === "Delivered") return setDialog({ kind: "deliver", delivery });
    void run(delivery, () => deliveryApi.advance(delivery._id, action.next as "Accepted" | "Picked Up" | "On The Way"), STEP_DONE[action.next]);
  };
  const arrive = (delivery: PartnerDelivery) => { void run(delivery, () => deliveryApi.arrived(delivery._id), "The customer knows you are here"); };
  const checkPayment = async (delivery: PartnerDelivery) => {
    setWorking(delivery._id);
    try {
      const { state, message } = await deliveryApi.momoCheck(delivery._id);
      if (state === "paid") toast.success(message, { duration: 6000 });
      else toast.info(message, { duration: 6000 });
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't check the payment. Try again."));
    } finally {
      setWorking(null);
    }
  };
  const decline = (delivery: PartnerDelivery) => setDialog({ kind: "decline", delivery });
  // "Customer unreachable" opens the same form with that reason already chosen.
  const fail = (delivery: PartnerDelivery, preset: FailureReason | "" = "") => { setReason(preset); setDialog({ kind: "fail", delivery }); };

  const busy = dialog !== null && working === dialog.delivery._id;
  const confirm = () => {
    if (!dialog) return;
    const { delivery } = dialog;
    if (dialog.kind === "decline") void run(delivery, () => deliveryApi.decline(delivery._id, note.trim()), "Delivery declined");
    if (dialog.kind === "fail" && reason) void run(delivery, () => deliveryApi.fail(delivery._id, reason, note.trim()), "Failed delivery reported");
  };

  const dialogs = (
    <>
      {dialog?.kind === "deliver" && (
        <DeliverDialog delivery={dialog.delivery} busy={busy} onClose={close} onRefused={() => fail(dialog.delivery, "Customer refused delivery")}
          onCheckPayment={() => { void checkPayment(dialog.delivery).then(close); }}
          onConfirm={(code, payment) => { void run(dialog.delivery, () => deliveryApi.deliver(dialog.delivery._id, code, payment), payment ? "Delivered and paid" : "Delivered. No cash to collect."); }} />
      )}
      {dialog?.kind === "decline" && (
        <PortalDialog title="Decline this delivery?" tone="danger" confirmLabel="Decline" busy={busy} onConfirm={confirm} onClose={close}
          description={<>Order #{dialog.delivery.order?.number} goes back to GreenFarm to assign to someone else.</>}>
          <label htmlFor="decline-reason" className="block text-ui-label font-medium text-app-green mb-1.5">Reason <span className="font-normal text-app-text-light">(optional)</span></label>
          <textarea id="decline-reason" rows={3} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} className={`${inputClass} resize-none`} placeholder="e.g. Too far from my area today" />
        </PortalDialog>
      )}
      {dialog?.kind === "fail" && (
        <PortalDialog title="Report failed delivery" tone="danger" confirmLabel="Report failure" busy={busy} disabled={!reason || (reason === "Other" && !note.trim())} onConfirm={confirm} onClose={close}
          description={<>GreenFarm will arrange another attempt for order #{dialog.delivery.order?.number}. Keep the items safe until they tell you what to do.</>}>
          <fieldset className="space-y-2">
            <legend className="text-ui-label font-medium text-app-green mb-2">What went wrong?</legend>
            {FAILURE_REASONS.map((option) => (
              <label key={option} className={`flex items-center gap-3 min-h-11 px-3 rounded-xl border text-ui-label cursor-pointer ${reason === option ? "border-red-300 bg-red-50 text-red-800" : "border-app-border text-zinc-700"}`}>
                <input type="radio" name="fail-reason" value={option} checked={reason === option} onChange={() => setReason(option)} className="accent-red-600" />
                {option}
              </label>
            ))}
          </fieldset>
          <label htmlFor="fail-note" className="block text-ui-label font-medium text-app-green mt-4 mb-1.5">Details {reason !== "Other" && <span className="font-normal text-app-text-light">(optional)</span>}</label>
          <textarea id="fail-note" rows={2} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} className={`${inputClass} resize-none`} placeholder="e.g. Called three times, no answer" />
        </PortalDialog>
      )}
    </>
  );

  return { working, next, arrive, checkPayment, decline, fail, dialogs };
}
