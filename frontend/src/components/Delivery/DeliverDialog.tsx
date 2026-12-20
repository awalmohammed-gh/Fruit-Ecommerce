/**
 * DeliverDialog: what a rider does at the door, in order: 1 the customer checks the items, 2 the customer pays, 3 the
 * customer gives the code. Module: components/Delivery; opened by useDeliveryActions.
 *
 * Payment has two choices, Cash or Mobile money, and the last button waits until all three steps are done.
 * - Cash: the rider takes it.
 * - Mobile money, when GreenFarm takes it through Paystack (order.momoOnline): choosing it tells the customer to pay on
 *   their order page (deliveryApi.arrived). Nothing counts as paid on the rider's word: the step turns green only once
 *   Paystack has confirmed the money. Meanwhile the dialog asks the server every 4 seconds, and "Check payment" asks
 *   Paystack at once. A payment the customer has started locks Cash until they cancel it on their page.
 * - Mobile money without Paystack, when GreenFarm has saved its own number (order.mobileMoney): as before, the customer
 *   pays that number and the rider types the transaction ID, which the office checks.
 * The server checks it all again and writes Delivered and Paid together.
 * Props: delivery, busy, onConfirm(code, payment; null when Paystack has the money), onRefused, onClose.
 * State: the tick, the payment choice, the transaction ID, the code, the pay screen, and the delivery as last read.
 */
import { useCallback, useState, type ReactNode } from "react";
import { BanknoteIcon, CheckCircle2Icon, LoaderCircleIcon, RefreshCwIcon, ScanEyeIcon, SmartphoneIcon } from "lucide-react";
import PayScreen from "./PayScreen";
import PortalDialog from "./PortalDialog";
import { inputClass } from "./ApplicationForm";
import toast, { errorMessage } from "../toast/toast";
import { deliveryApi, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";
import { cedis } from "../../utils/delivery";
import { cleanReference, isReference, paidOnline, type DoorPayment, type PaymentWay } from "../../utils/doorPayment";

interface Props {
  delivery: PartnerDelivery; busy: boolean;
  onConfirm: (code: string, payment: DoorPayment | null) => void; onRefused: () => void; onClose: () => void;
}

/** One numbered step; the number turns green once it is done. */
const Step = ({ number, title, done, children }: { number: number; title: string; done: boolean; children: ReactNode }) => (
  <section className="flex gap-3" aria-labelledby={`door-step-${number}`}>
    <span aria-hidden="true" className={`size-7 shrink-0 rounded-full flex-center text-ui-label font-semibold ${done ? "bg-app-green text-white" : "bg-app-cream text-app-green"}`}>{number}</span>
    <div className="min-w-0 flex-1">
      <h3 id={`door-step-${number}`} className="text-ui-label font-semibold text-app-green mb-2 mt-1">{title}</h3>
      {children}
    </div>
  </section>
);
const choiceClass = (chosen: boolean, locked = false) =>
  `flex items-center gap-3 min-h-12 px-3 rounded-xl border text-ui-label ${locked ? "opacity-50 cursor-not-allowed border-app-border text-zinc-500" : chosen ? "cursor-pointer border-app-green bg-green-50 text-app-green" : "cursor-pointer border-app-border text-zinc-700"}`;

export default function DeliverDialog({ delivery, busy, onConfirm, onRefused, onClose }: Props) {
  // The delivery as last read: the mobile money payment changes while the dialog is open.
  const [live, setLive] = useState(delivery);
  const order = live.order;
  const online = !!order?.momoOnline;
  const paidByMomo = paidOnline(order);
  const paying = !paidByMomo && !!order?.momoPending;
  const [checked, setChecked] = useState(false);
  // A payment already started or made on the order page is mobile money from the start.
  const [method, setMethod] = useState<PaymentWay | "">(paidByMomo || paying ? "mobile-money" : "");
  const [reference, setReference] = useState("");
  const [code, setCode] = useState("");
  const [showing, setShowing] = useState(false);
  const [asking, setAsking] = useState(false);
  const account = order?.mobileMoney ?? null;
  const offersMomo = online || !!account;
  const waitingForMomo = online && method === "mobile-money" && !paidByMomo;
  const paid = paidByMomo || (method === "cash" && !paying) || (!online && method === "mobile-money" && isReference(reference));

  const refresh = useCallback(() => {
    deliveryApi.get(delivery._id).then(({ delivery: next }) => setLive(next), () => undefined);
  }, [delivery._id]);
  // While the rider waits for the customer's mobile money.
  useVisiblePolling(refresh, 4_000, waitingForMomo);

  const choose = async (next: PaymentWay) => {
    setMethod(next);
    // Mobile money through Paystack: the customer's order page now shows "Pay with mobile money".
    if (next !== "mobile-money" || !online || order?.arrivedAt) return;
    setAsking(true);
    try {
      setLive((await deliveryApi.arrived(delivery._id)).delivery);
      toast.info("The customer can now pay on their order page", { duration: 4000 });
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't tell the customer. Try again."));
      setMethod("");
    } finally {
      setAsking(false);
    }
  };
  const checkPayment = async () => {
    setAsking(true);
    try {
      const { state, message } = await deliveryApi.momoCheck(delivery._id);
      if (state === "paid") toast.success(message, { duration: 5000 });
      else toast.info(message, { duration: 5000 });
      setLive((await deliveryApi.get(delivery._id)).delivery);
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't check the payment. Try again."));
    } finally {
      setAsking(false);
    }
  };

  const ways = [
    { value: "cash" as const, label: "Cash", Icon: BanknoteIcon, locked: paying || paidByMomo },
    ...(offersMomo ? [{ value: "mobile-money" as const, label: "Mobile money", Icon: SmartphoneIcon, locked: false }] : []),
  ];

  // The pay screen is beside the dialog, not inside it: React would pass its Escape and clicks on to the dialog.
  return (<>
    <PortalDialog title={`Deliver order #${order?.number ?? ""}`} confirmLabel={paidByMomo ? "Delivered" : "Delivered and paid"} busy={busy || asking}
      disabled={!checked || !paid || code.length !== 6}
      onClose={onClose} onConfirm={() => {
        if (paidByMomo) onConfirm(code, null);
        else if (method === "cash") onConfirm(code, { method });
        else if (method === "mobile-money" && !online) onConfirm(code, { method, reference: cleanReference(reference) });
      }}>
      <div className="space-y-5 mt-4">
        <Step number={1} title="Let the customer check the items" done={checked}>
          {order && <ul className="text-ui-body text-zinc-600 mb-2">{order.items.map((item, index) => <li key={index}>{item.quantity} × {item.name} ({item.unit})</li>)}</ul>}
          <label className={choiceClass(checked)}>
            <input type="checkbox" checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)} className="size-5 accent-app-green" />
            The customer checked the items
          </label>
        </Step>

        <Step number={2} title={`Payment: ${cedis(order?.total ?? 0)}`} done={paid}>
          <div role="radiogroup" aria-labelledby="door-step-2" className="space-y-2">
            {ways.map(({ value, label, Icon, locked }) => (
              <label key={value} className={choiceClass(method === value, locked)}>
                <input type="radio" name="door-payment" value={value} checked={method === value} disabled={busy || asking || locked}
                  onChange={() => { void choose(value); }} className="size-4 accent-app-green" />
                <Icon className="size-5 shrink-0" aria-hidden="true" />{label}
              </label>
            ))}
          </div>
          {paying && <p className="text-ui-caption text-app-text-light mt-2">The customer started paying by mobile money. To take cash instead, they cancel it on their order page first.</p>}
          {!offersMomo && <p className="text-ui-caption text-app-text-light mt-2">Only cash for now. Never take mobile money on your own number.</p>}

          {/* Mobile money through Paystack: the customer pays on their own page; paid only when Paystack confirms it. */}
          {online && method === "mobile-money" && (paidByMomo ? (
            <p role="status" className="mt-3 flex items-start gap-2 rounded-xl bg-green-50 border border-green-200 px-3 py-2 text-ui-body text-green-800">
              <CheckCircle2Icon className="size-5 shrink-0" aria-hidden="true" />
              <span><strong>Paid by mobile money.</strong> Do not take cash.</span>
            </p>
          ) : (
            <div role="status" className="mt-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-ui-body text-amber-900 space-y-2">
              <p className="flex items-start gap-2">
                <LoaderCircleIcon className="size-5 shrink-0 animate-spin" aria-hidden="true" />
                <span>{paying ? <><strong>The customer is paying.</strong> Wait for them to approve it on their phone.</>
                  : <><strong>Ask the customer to open their GreenFarm order page</strong> and tap "Pay with mobile money".</>} This turns green by itself once the money arrives.</span>
              </p>
              <button type="button" disabled={busy || asking} onClick={() => { void checkPayment(); }}
                className="w-full min-h-11 rounded-xl bg-white border border-amber-300 text-ui-button font-semibold text-amber-900 flex-center gap-2 disabled:opacity-60">
                <RefreshCwIcon className={`size-4 ${asking ? "animate-spin" : ""}`} aria-hidden="true" />Check payment
              </button>
            </div>
          ))}

          {/* Mobile money to GreenFarm's own number (no Paystack): the transaction ID, checked by the office. */}
          {!online && account && <button type="button" disabled={busy} onClick={() => setShowing(true)}
            className="mt-2 w-full min-h-12 px-3 py-2 rounded-xl border-2 border-app-green text-app-green text-ui-button font-semibold flex-center gap-2 hover:bg-green-50">
            <ScanEyeIcon className="size-5 shrink-0" aria-hidden="true" />No cash? Show where to pay
          </button>}
          {!online && account && method === "mobile-money" && (
            <div className="mt-3 rounded-xl bg-app-cream p-3">
              <label htmlFor="door-reference" className="block text-ui-label font-medium text-app-green mb-1.5">Transaction ID from the customer's message</label>
              <input id="door-reference" value={reference} maxLength={60} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={busy}
                onChange={(event) => setReference(event.target.value)} className={inputClass} placeholder="e.g. 12345678901" aria-describedby="door-reference-hint" />
              <p id="door-reference-hint" className="text-ui-caption text-app-text-light mt-1.5">The office checks this ID, then the customer gets their receipt. Not sure the money arrived? Call GreenFarm before you finish.</p>
            </div>
          )}
        </Step>

        <Step number={3} title="Last, ask for the delivery code" done={code.length === 6}>
          <label htmlFor="delivery-otp" className="block text-ui-caption text-app-text-light mb-1.5">6 digits on the customer's order page</label>
          <input id="delivery-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} disabled={busy}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} placeholder="000000"
            className="w-full h-14 px-4 text-center text-ui-field font-mono tracking-[0.5em] rounded-xl border border-app-border focus:border-app-green focus:ring-2 focus:ring-app-green/20 outline-none" />
          <p className="text-ui-caption text-app-text-light mt-1.5">Code missing? Call GreenFarm while you are still at the door.</p>
        </Step>

        <button type="button" onClick={onRefused} disabled={busy} className="w-full min-h-11 text-ui-button font-semibold text-red-700 rounded-xl hover:bg-red-50">
          The customer won't take it or can't pay
        </button>
      </div>
    </PortalDialog>
    {showing && order && account && <PayScreen number={order.number} total={order.total} account={account} onClose={() => setShowing(false)} />}
  </>);
}
