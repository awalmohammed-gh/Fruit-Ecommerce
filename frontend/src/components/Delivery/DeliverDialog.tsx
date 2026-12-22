/**
 * DeliverDialog: what a rider does at the door, in order: 1 the customer checks the items, 2 the rider enters the
 * customer's code, checked at once (deliveryApi.checkCode), 3 the customer pays. Module: components/Delivery; opened
 * by useDeliveryActions. The code comes before the money, so nobody pays the wrong rider, and a wrong code is caught
 * before anyone has paid. The goods are handed over only once the payment shows as paid.
 *
 * Payment opens once the code is right, with two choices, Cash or Mobile money. Customers never pay on their order page:
 * - Cash: the rider taps "Cash received" and the delivery is done (the code isn't asked again).
 * - Mobile money, when GreenFarm takes it through Paystack (order.momoOnline): the rider types the customer's number
 *   (filled in from the delivery address) and taps the network (MTN, Telecel, AirtelTigo; guessed from the number,
 *   which can be changed), then "Send payment request" (deliveryApi.momoCharge). The server charges the order's exact
 *   total; the customer approves the prompt on their own phone with their PIN, which the rider never asks for. Some
 *   networks first send the customer a one-time code: a box then asks for it (deliveryApi.momoCode). Nothing counts as
 *   paid on the rider's word: once Paystack confirms the money the server finishes the delivery by itself and the dialog
 *   closes with "Paid and delivered" (onFinished). Meanwhile it asks the server every 4 seconds, "Check payment" asks
 *   Paystack at once, and "Cancel request" stops it (deliveryApi.momoCancel) so the rider can take cash or try again.
 *   A waiting request locks Cash. At most 3 requests per order.
 * - Mobile money without Paystack, when GreenFarm has saved its own number (order.mobileMoney): as before, the customer
 *   pays that number and the rider types the transaction ID, which the office checks.
 * An order already paid by mobile money is delivered as soon as the code is right.
 * The server checks it all again and writes Delivered and Paid together.
 * Props: delivery, busy, onConfirm(code, payment; null when Paystack has the money), onFinished(message), onRefused, onClose.
 * State: the tick, the code, the payment choice, the transaction ID, the number, network and one-time code, the pay
 * screen, and the delivery as last read.
 */
import { useCallback, useState, type ReactNode } from "react";
import { BanknoteIcon, CheckCircle2Icon, KeyRoundIcon, LoaderCircleIcon, LockIcon, RefreshCwIcon, ScanEyeIcon, SendIcon, SmartphoneIcon, XCircleIcon } from "lucide-react";
import PayScreen from "./PayScreen";
import PortalDialog from "./PortalDialog";
import { inputClass } from "./ApplicationForm";
import toast, { errorMessage } from "../toast/toast";
import { deliveryApi, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";
import { cedis } from "../../utils/delivery";
import { MOMO_NETWORKS, cleanReference, guessNetwork, isReference, momoPhone, networkName, paidOnline, tripDue, type DoorPayment, type MomoNetwork, type PaymentWay } from "../../utils/doorPayment";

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
  // The delivery as last read: the code check and the mobile money request change it while the dialog is open.
  const [live, setLive] = useState(delivery);
  const order = live.order;
  const online = !!order?.momoOnline;
  const codeChecked = !!order?.codeChecked;
  const paidByMomo = paidOnline(order);
  const paying = !paidByMomo && !!order?.momoPending;
  const request = order?.momoRequest ?? null;
  const triesLeft = order?.momoTriesLeft ?? 3;
  const [checked, setChecked] = useState(codeChecked);
  const [code, setCode] = useState("");
  // A request already waiting, or a payment already made, is mobile money from the start.
  const [method, setMethod] = useState<PaymentWay | "">(paidByMomo || paying ? "mobile-money" : "");
  const [reference, setReference] = useState("");
  // The customer's number from the delivery address, and the network it most likely belongs to.
  const [phone, setPhone] = useState(() => momoPhone(order?.recipient.phone ?? "") || (order?.recipient.phone ?? ""));
  const [network, setNetwork] = useState<MomoNetwork | "">(() => guessNetwork(momoPhone(order?.recipient.phone ?? "")) ?? "");
  const [networkChosen, setNetworkChosen] = useState(false);
  const [oneTimeCode, setOneTimeCode] = useState("");
  const [showing, setShowing] = useState(false);
  const [asking, setAsking] = useState(false);
  const account = order?.mobileMoney ?? null;
  const offersMomo = online || !!account;
  const waitingForMomo = codeChecked && online && method === "mobile-money" && !paidByMomo;
  const paid = (method === "cash" && !paying) || (!online && method === "mobile-money" && isReference(reference));
  const number = momoPhone(phone);
  // A trip (several sellers' parts of one checkout): one code and one payment for every part.
  const trip = order?.trip && order.trip.parts.length > 1 ? order.trip : null;
  const amount = tripDue(order?.total ?? 0, trip);
  const total = cedis(amount);

  // Finished by the server (paid by mobile money after the code): close with the news.
  const read = useCallback((next: PartnerDelivery) => {
    if (next.status === "Delivered") onFinished(DONE_BY_MOMO);
    else setLive(next);
  }, [onFinished]);
  const refresh = useCallback(() => {
    deliveryApi.get(delivery._id).then(({ delivery: next }) => read(next), () => undefined);
  }, [delivery._id, read]);
  // While the rider waits for the customer to approve the request.
  useVisiblePolling(refresh, 4_000, waitingForMomo && paying);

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
  /** Runs one mobile money step, says what came of it, and reads the delivery again. */
  const momoStep = async (work: () => Promise<{ state: string; message: string }>, failure: string) => {
    setAsking(true);
    try {
      const { state, message } = await work();
      if (state === "paid") toast.success(message, { duration: 5000 });
      else if (state === "failed" || state === "problem") toast.warning(message, { duration: 8000 });
      else toast.info(message, { duration: 5000 });
      read((await deliveryApi.get(delivery._id)).delivery);
      return state;
    } catch (error) {
      toast.error(errorMessage(error, failure));
      return "error";
    } finally {
      setAsking(false);
    }
  };
  const sendRequest = () => momoStep(() => deliveryApi.momoCharge(delivery._id, number, network),
    "Couldn't send the request. Try again, or take cash.").then((state) => { if (state === "code") setOneTimeCode(""); });
  const sendCode = () => momoStep(() => deliveryApi.momoCode(delivery._id, oneTimeCode), "Couldn't send the code. Try again.").then(() => setOneTimeCode(""));
  const checkPayment = () => momoStep(() => deliveryApi.momoCheck(delivery._id), "Couldn't check the payment. Try again.");
  const cancelRequest = () => momoStep(() => deliveryApi.momoCancel(delivery._id), "Couldn't cancel the request. Try again.");
  const typePhone = (text: string) => {
    setPhone(text);
    // Follows the number until the rider picks a network themselves.
    const guess = guessNetwork(momoPhone(text));
    if (!networkChosen && guess) setNetwork(guess);
  };

  const ways = [
    { value: "cash" as const, label: "Cash", Icon: BanknoteIcon, locked: paying || paidByMomo },
    ...(offersMomo ? [{ value: "mobile-money" as const, label: "Mobile money", Icon: SmartphoneIcon, locked: false }] : []),
  ];
  const confirmLabel = !codeChecked ? "Check the code first" : waitingForMomo ? "Waiting for the payment" : method === "cash" ? "Cash received: delivered" : "Paid: delivered";
  const working = busy || asking;
  const smallButton = "w-full min-h-11 rounded-xl text-ui-button font-semibold flex-center gap-2 disabled:opacity-60";

  // The pay screen is beside the dialog, not inside it: React would pass its Escape and clicks on to the dialog.
  return (<>
    <PortalDialog title={`Deliver order #${order?.number ?? ""}`} confirmLabel={confirmLabel} busy={working}
      disabled={!codeChecked || !paid}
      onClose={onClose} onConfirm={() => {
        if (method === "cash") onConfirm("", { method });
        else if (method === "mobile-money" && !online) onConfirm("", { method, reference: cleanReference(reference) });
      }}>
      <div className="space-y-5 mt-4">
        <Step number={1} title="Let the customer check the items" done={checked}>
          {order && !trip && <ul className="text-ui-body text-zinc-600 mb-2">{order.items.map((item, index) => <li key={index}>{item.quantity} × {item.name} ({item.unit})</li>)}</ul>}
          {trip && <div className="text-ui-body text-zinc-600 mb-2 space-y-2">{trip.parts.filter((part) => part.status !== "Cancelled").map((part) => <div key={part._id}>
            <p className="font-semibold text-zinc-800">{part.seller} · order #{part.number}</p>
            <ul>{part.items.map((item, index) => <li key={index}>{item.quantity} × {item.name} ({item.unit})</li>)}</ul>
          </div>)}</div>}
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
            <input id="delivery-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} disabled={working || !checked}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} placeholder="000000"
              // Enter checks the code instead of sending the dialog.
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void checkCode(); } }}
              aria-describedby="delivery-otp-hint"
              className="w-full h-14 px-4 text-center text-ui-field font-mono tracking-[0.5em] rounded-xl border border-app-border focus:border-app-green focus:ring-2 focus:ring-app-green/20 outline-none disabled:bg-zinc-50" />
            <p id="delivery-otp-hint" className="text-ui-caption text-app-text-light mt-1.5">{checked ? "Code missing? Call GreenFarm while you are still at the door." : "Tick step 1 first."}</p>
            <button type="button" disabled={working || !checked || code.length !== 6} onClick={() => { void checkCode(); }}
              className="mt-2 w-full min-h-12 rounded-xl bg-app-green text-white text-ui-button font-semibold flex-center gap-2 hover:bg-app-green-light disabled:opacity-50">
              {asking ? <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2Icon className="size-4" aria-hidden="true" />}Check code
            </button>
          </>}
        </Step>

        <Step number={3} title={`Payment: ${total}`} done={paid}>
          {!codeChecked ? (
            <p className="flex items-start gap-2 text-ui-body text-app-text-light">
              <LockIcon className="size-4 mt-0.5 shrink-0" aria-hidden="true" />
              {paidByMomo ? "Already paid by mobile money. Check the code to finish." : "Opens once the code is right. Don't take any money before that."}
            </p>
          ) : <>
            <div role="radiogroup" aria-labelledby="door-step-3" className="space-y-2">
              {ways.map(({ value, label, Icon, locked }) => (
                <label key={value} className={choiceClass(method === value, locked)}>
                  <input type="radio" name="door-payment" value={value} checked={method === value} disabled={working || locked}
                    onChange={() => setMethod(value)} className="size-4 accent-app-green" />
                  <Icon className="size-5 shrink-0" aria-hidden="true" />{label}
                </label>
              ))}
            </div>
            {paying && <p className="text-ui-caption text-app-text-light mt-2">A mobile money request is waiting for the customer. To take cash instead, cancel the request first.</p>}
            {!offersMomo && <p className="text-ui-caption text-app-text-light mt-2">Only cash for now. Never take mobile money on your own number.</p>}
            {method === "cash" && !paying && <p className="text-ui-caption text-app-text-light mt-2">Take {total} in cash, then tap "Cash received" and hand over the items.</p>}

            {/* Mobile money through Paystack: the rider sends a request to the customer's phone; delivered once Paystack confirms it. */}
            {waitingForMomo && !paying && (triesLeft > 0 ? (
              <div className="mt-3 rounded-xl bg-app-cream p-3 space-y-3">
                <div>
                  <label htmlFor="door-momo-phone" className="block text-ui-label font-medium text-app-green mb-1.5">The customer's mobile money number</label>
                  <input id="door-momo-phone" type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={phone} disabled={working}
                    onChange={(event) => typePhone(event.target.value)} className={inputClass} placeholder="e.g. 024 123 4567" aria-describedby="door-momo-phone-hint" />
                  <p id="door-momo-phone-hint" className="text-ui-caption text-app-text-light mt-1.5">
                    {phone && !number ? "Type 10 digits, like 024 123 4567." : "Filled in from the delivery address. Change it if the customer pays from another number."}
                  </p>
                </div>
                <fieldset>
                  <legend className="block text-ui-label font-medium text-app-green mb-1.5">Network</legend>
                  <div className="grid grid-cols-3 gap-2">
                    {MOMO_NETWORKS.map(({ code: value, name }) => (
                      <label key={value} className={`${choiceClass(network === value)} justify-center px-2 text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-app-green/40`}>
                        <input type="radio" name="door-momo-network" value={value} checked={network === value} disabled={working} className="sr-only"
                          onChange={() => { setNetwork(value); setNetworkChosen(true); }} />
                        {name}
                      </label>
                    ))}
                  </div>
                  <p className="text-ui-caption text-app-text-light mt-1.5">Chosen from the number. Ask the customer if they moved their number to another network.</p>
                </fieldset>
                <button type="button" disabled={working || !number || !network} onClick={() => { void sendRequest(); }}
                  className="w-full min-h-12 rounded-xl bg-app-green text-white text-ui-button font-semibold flex-center gap-2 hover:bg-app-green-light disabled:opacity-50">
                  {asking ? <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" /> : <SendIcon className="size-4" aria-hidden="true" />}Send payment request of {total}
                </button>
                <p className="text-ui-caption text-app-text-light">
                  The customer gets a prompt on their phone and approves it with their own PIN. Never ask for their PIN.
                  {triesLeft < 3 && ` ${triesLeft} ${triesLeft === 1 ? "request" : "requests"} left for this order.`}
                </p>
              </div>
            ) : (
              <p role="status" className="mt-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-ui-body text-amber-900">
                No more mobile money requests for this order. Take cash, or call GreenFarm.
              </p>
            ))}

            {/* A request is waiting: approve on the customer's phone (after their one-time code, on some networks). */}
            {waitingForMomo && paying && (
              <div role="status" className="mt-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-ui-body text-amber-900 space-y-2">
                <p className="flex items-start gap-2">
                  <LoaderCircleIcon className="size-5 shrink-0 animate-spin" aria-hidden="true" />
                  <span>
                    {request?.network ? <><strong>Request sent to {request.phone} ({networkName(request.network)}).</strong> </> : <><strong>A mobile money payment is waiting.</strong> </>}
                    {request?.needsCode ? "The customer's network sent them a one-time code: ask for it and type it below." : "Ask the customer to approve it on their phone with their PIN."}
                    {" "}Keep the items until it is paid: the delivery then finishes by itself.
                  </span>
                </p>
                {request?.display && !request.needsCode && <p className="text-ui-caption">Paystack: {request.display}</p>}
                {request?.needsCode && (
                  <div className="space-y-2">
                    <label htmlFor="door-momo-code" className="block text-ui-label font-medium">One-time code the customer received</label>
                    <input id="door-momo-code" inputMode="numeric" autoComplete="off" maxLength={8} value={oneTimeCode} disabled={working}
                      onChange={(event) => setOneTimeCode(event.target.value.replace(/\D/g, ""))} className={inputClass} placeholder="e.g. 123456" />
                    <button type="button" disabled={working || oneTimeCode.length < 4} onClick={() => { void sendCode(); }}
                      className={`${smallButton} bg-app-green text-white hover:bg-app-green-light`}>
                      <KeyRoundIcon className="size-4" aria-hidden="true" />Send code
                    </button>
                    <p className="text-ui-caption">This is a code from the network, not the customer's PIN. Never ask for their PIN.</p>
                  </div>
                )}
                <button type="button" disabled={working} onClick={() => { void checkPayment(); }}
                  className={`${smallButton} bg-white border border-amber-300 text-amber-900`}>
                  <RefreshCwIcon className={`size-4 ${asking ? "animate-spin" : ""}`} aria-hidden="true" />Check payment
                </button>
                <button type="button" disabled={working} onClick={() => { void cancelRequest(); }}
                  className={`${smallButton} text-red-700 hover:bg-red-50`}>
                  <XCircleIcon className="size-4" aria-hidden="true" />Cancel request (take cash or try again)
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
    {showing && order && account && <PayScreen number={order.number} total={amount} account={account} onClose={() => setShowing(false)} />}
  </>);
}
