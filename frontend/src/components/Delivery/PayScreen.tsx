/**
 * PayScreen: what the rider holds up to a customer who has no cash: the amount, GreenFarm's mobile money number and
 * account name, and the order number, large enough to read from the rider's phone. Module: components/Delivery; opened
 * from DeliverDialog. It only shows; the rider records the payment back in the dialog.
 * Props: number (the order), total, account (GreenFarm's, from the server), onClose. Not for the rider's own number.
 */
import { useEffect, useRef } from "react";
import { cedis } from "../../utils/delivery";
import type { MobileMoney } from "../../utils/doorPayment";

export default function PayScreen({ number, total, account, onClose }: { number: string; total: number; account: MobileMoney; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog ref={ref} aria-labelledby="pay-screen-title" onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-0 w-screen h-dvh max-w-none max-h-none overflow-y-auto bg-app-green text-white">
      <div className="min-h-full max-w-md mx-auto p-6 flex flex-col justify-center text-center gap-6">
        <div>
          <h2 id="pay-screen-title" className="text-ui-section">Pay GreenFarm by mobile money</h2>
          <p className="text-ui-body text-white/80 mt-1">Order #{number}</p>
        </div>
        <p className="text-5xl font-bold tabular-nums">{cedis(total)}</p>
        <dl className="rounded-2xl bg-white text-app-green p-5 space-y-4">
          <div><dt className="text-ui-label text-zinc-600">{account.network} number</dt><dd className="text-3xl font-bold tabular-nums break-words">{account.number}</dd></div>
          <div><dt className="text-ui-label text-zinc-600">Account name</dt><dd className="text-ui-section font-semibold break-words">{account.name}</dd></div>
          <div><dt className="text-ui-label text-zinc-600">Write this as the reference</dt><dd className="text-ui-section font-semibold">{number}</dd></div>
        </dl>
        <p className="text-ui-body text-white/90">Check the name before you send. Then show the rider the transaction ID in your message.</p>
        <button type="button" autoFocus onClick={onClose} className="w-full min-h-13 rounded-xl bg-white text-app-green text-ui-button font-semibold">Back to the delivery</button>
      </div>
    </dialog>
  );
}
