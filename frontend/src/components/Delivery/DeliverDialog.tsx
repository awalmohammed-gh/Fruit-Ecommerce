/**
 * DeliverDialog: what a rider does at the door, in order: 1 the customer checks the items, 2 the rider enters the
 * customer's code, checked at once (deliveryApi.checkCode), 3 the customer pays. Module: components/Delivery; opened
 * by useDeliveryActions. The code comes before the money, so nobody pays the wrong rider, and a wrong code is caught
 * before anyone has paid. The goods are handed over only once the payment shows as paid.
 *
 * Payment opens once the code is right, with two choices, Cash or Mobile money:
 * - Cash: the rider taps "Cash received" and the delivery is done (the code isn't asked again).
 * - Mobile money, when GreenFarm takes it through Paystack (order.momoOnline): choosing it tells the customer to pay on
 *   their order page (deliveryApi.arrived). Nothing counts as paid on the rider's word: once Paystack confirms the money
 *   the server finishes the delivery by itself, and the dialog closes with "Paid and delivered" (onFinished). Meanwhile
 *   it asks the server every 4 seconds, and "Check payment" asks Paystack at once. A payment the customer has started
 *   locks Cash until they cancel it on their page.
 * - Mobile money without Paystack, when GreenFarm has saved its own number (order.mobileMoney): as before, the customer
 *   pays that number and the rider types the transaction ID, which the office checks.
 * An order the customer already paid on their page is delivered as soon as the code is right.
 * The server checks it all again and writes Delivered and Paid together.
 * Props: delivery, busy, onConfirm(code, payment; null when Paystack has the money), onFinished(message), onRefused, onClose.
 * State: the tick, the code, the payment choice, the transaction ID, the pay screen, and the delivery as last read.
 */
import { useCallback, useState, type ReactNode } from "react";
import { BanknoteIcon, CheckCircle2Icon, LoaderCircleIcon, LockIcon, RefreshCwIcon, ScanEyeIcon, SmartphoneIcon } from "lucide-react";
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
  onConfirm: (code: string, payment: DoorPayment | null) => void;
  /** The server finished the delivery itself (paid by mobile money after the code): close and refresh. */
  onFinished: (message: string) => void;
  onRefused: () => void; onClose: () => void;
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
const DONE_BY_MOMO = "Paid by mobile money and delivered. Hand over the items.";

export default function DeliverDialog({ delivery, busy, onConfirm, onFinished, onRefused, onClose }: Props) {
  // The delivery as last read: the code check and the mobile money payment change it while the dialog is open.
  const [live, setLive] = useState(delivery);
  const order = live.order;
  const online = !!order?.momoOnline;
  const codeChecked = !!order?.codeChecked;
  const paidByMomo = paidOnline(order);
  const paying = !paidByMomo && !!order?.momoPending;
  const [checked, setChecked] = useState(codeChecked);
  const [code, setCode] = useState("");
  // A payment already started or made on the order page is mobile money from the start.
  const [method, setMethod] = useState<PaymentWay | "">(paidByMomo || paying ? "mobile-money" : "");
  const [reference, setReference] = useState("");
  const [showing, setShowing] = useState(false);
  const [asking, setAsking] = useState(false);
  const account = order?.mobileMoney ?? null;
  const offersMomo = online || !!account;
  const waitingForMomo = codeChecked && online && method === "mobile-money" && !paidByMomo;
  const paid = (method === "cash" && !paying) || (!online && method === "mobile-money" && isReference(reference));

  // Finished by the server (paid by mobile money after the code): close with the news.
  const read = useCallback((next: PartnerDelivery) => {
    if (next.status === "Delivered") onFinished(DONE_BY_MOMO);
    else setLive(next);
  }, [onFinished]);
  const refresh = useCallback(() => {
    deliveryApi.get(delivery._id).then(({ delivery: next }) => read(next), () => undefined);
  }, [delivery._id, read]);
  // While the rider waits for the customer's mobile money.
  useVisiblePolling(refresh, 4_000, waitingForMomo);

  const checkCode = async () => {
    if (!checked || code.length !== 6 || asking) return;
    setAsking(true);
    try {
      const { delivery: next, message } = await deliveryApi.checkCode(delivery._id, code);
      if (next.status === "Delivered") onFinished(message);
      else {
        toast.success(message, { duration: 3000 });
        setLive(next);
      }
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't check the code. Try again."));
      setCode("");
    } finally {
      setAsking(false);
    }
  };
  const choose = async (next: PaymentWay) => {
    setMethod(next);
    // Mobile money through Paystack: the customer's order page now shows "Pay with mobile money".
    if (next !== "mobile-money" || !online || order?.arrivedAt) return;
    setAsking(true);
    try {
      read((await deliveryApi.arrived(delivery._id)).delivery);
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
      read((await deliveryApi.get(delivery._id)).delivery);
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
  const confirmLabel = !codeChecked ? "Check the code first" : waitingForMomo ? "Waiting for the payment" : method === "cash" ? "Cash received: delivered" : "Paid: delivered";

  // The pay screen is beside the dialog, not inside it: React would pass its Escape and clicks on to the dialog.
  return (<>
    <PortalDialog title={`Deliver order #${order?.number ?? ""}`} confirmLabel={confirmLabel} busy={busy || asking}
      disabled={!codeChecked || !paid}
      onClose={onClose} onConfirm={() => {
        if (method === "cash") onConfirm("", { method });
        else if (method === "mobile-money" && !online) onConfirm("", { method, reference: cleanReference(reference) });
      }}>
      <div className="space-y-5 mt-4">
        <Step number={1} title="Let the customer check the items" done={checked}>
          {order && <ul className="text-ui-body text-zinc-600 mb-2">{order.items.map((item, index) => <li key={index}>{item.quantity} × {item.name} ({item.unit})</li>)}</ul>}
          <label className={choiceClass(checked, codeChecked)}>
            <input type="checkbox" checked={checked} disabled={busy || codeChecked} onChange={(event) => setChecked(event.target.checked)} className="size-5 accent-app-green" />
            The customer checked the items
          </label>
        </Step>

        <Step number={2} title="Ask for the delivery code" done={codeChecked}>
          {codeChecked ? (
            <p role="status" className="flex items-start gap-2 rounded-xl bg-green-50 border border-green-200 px-3 py-2 text-ui-body text-green-800">
              <CheckCircle2Icon className="size-5 shrink-0" aria-hidden="true" />
              <span><strong>Right customer.</strong> Now take the payment. Keep the items until it shows as paid.</span>
            </p>
          ) : <>
            <label htmlFor="delivery-otp" className="block text-ui-caption text-app-text-light mb-1.5">6 digits on the customer's order page</label>
            <input id="delivery-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} disabled={busy || asking || !checked}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} placeholder="000000"
              // Enter checks the code instead of sending the dialog.
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void checkCode(); } }}
              aria-describedby="delivery-otp-hint"
              className="w-full h-14 px-4 text-center text-ui-field font-mono tracking-[0.5em] rounded-xl border border-app-border focus:border-app-green focus:ring-2 focus:ring-app-green/20 outline-none disabled:bg-zinc-50" />
            <p id="delivery-otp-hint" className="text-ui-caption text-app-text-light mt-1.5">{checked ? "Code missing? Call GreenFarm while you are still at the door." : "Tick step 1 first."}</p>
            <button type="button" disabled={busy || asking || !checked || code.length !== 6} onClick={() => { void checkCode(); }}
              className="mt-2 w-full min-h-12 rounded-xl bg-app-green text-white text-ui-button font-semibold flex-center gap-2 hover:bg-app-green-light disabled:opacity-50">
              {asking ? <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2Icon className="size-4" aria-hidden="true" />}Check code
            </button>
          </>}
        </Step>

        <Step number={3} title={`Payment: ${cedis(order?.total ?? 0)}`} done={paid}>
          {!codeChecked ? (
            <p className="flex items-start gap-2 text-ui-body text-app-text-light">
              <LockIcon className="size-4 mt-0.5 shrink-0" aria-hidden="true" />
              {paidByMomo ? "Already paid by mobile money. Check the code to finish." : "Opens once the code is right. Don't take any money before that."}
            </p>
          ) : <>
            <div role="radiogroup" aria-labelledby="door-step-3" className="space-y-2">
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
            {method === "cash" && !paying && <p className="text-ui-caption text-app-text-light mt-2">Take {cedis(order?.total ?? 0)} in cash, then tap "Cash received" and hand over the items.</p>}

            {/* Mobile money through Paystack: the customer pays on their own page; delivered once Paystack confirms it. */}
            {waitingForMomo && (
              <div role="status" className="mt-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-ui-body text-amber-900 space-y-2">
                <p className="flex items-start gap-2">
                  <LoaderCircleIcon className="size-5 shrink-0 animate-spin" aria-hidden="true" />
                  <span>{paying ? <><strong>The customer is paying.</strong> Wait for them to approve it on their phone.</>
                    : <><strong>Ask the customer to open their GreenFarm order page</strong> and tap "Pay with mobile money".</>} Keep the items until it is paid: the delivery then finishes by itself.</span>
                </p>
                <button type="button" disabled={busy || asking} onClick={() => { void checkPayment(); }}
                  className="w-full min-h-11 rounded-xl bg-white border border-amber-300 text-ui-button font-semibold text-amber-900 flex-center gap-2 disabled:opacity-60">
                  <RefreshCwIcon className={`size-4 ${asking ? "animate-spin" : ""}`} aria-hidden="true" />Check payment
                </button>
              </div>
            )}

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
          </>}
        </Step>

        <button type="button" onClick={onRefused} disabled={busy} className="w-full min-h-11 text-ui-button font-semibold text-red-700 rounded-xl hover:bg-red-50">
          The customer won't take it or can't pay
        </button>
      </div>
    </PortalDialog>
    {showing && order && account && <PayScreen number={order.number} total={order.total} account={account} onClose={() => setShowing(false)} />}
  </>);
}
