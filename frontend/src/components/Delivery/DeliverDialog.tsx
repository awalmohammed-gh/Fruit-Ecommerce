/**
 * DeliverDialog: what a rider does at the door, in order: 1 the customer checks the items, 2 the customer pays, 3 the
 * customer gives the code. Module: components/Delivery; opened by useDeliveryActions.
 *
 * Everything is in view with its direction, and the last button waits until all three are done. Mobile money is
 * offered only when GreenFarm has a number (order.mobileMoney, from the server), and shows that number so the customer
 * never pays the rider's own; "Show the customer where to pay" opens it full screen (PayScreen) before anything is
 * chosen. The server checks it all again and writes Delivered and Paid together.
 * Paid on the customer's order page (Paystack): step 2 says so and there is nothing to choose; the payment sent is null.
 * A payment still open there: cash can't be chosen until "Check payment" says it failed or the customer cancels it.
 * Props: delivery, busy, onConfirm(code, payment), onCheckPayment, onRefused (the customer won't take or pay for it), onClose.
 * State: the tick, the payment, the transaction ID, the code and whether the pay screen is open; kept when the server refuses, so nothing is retyped.
 */
import { useState, type ReactNode } from "react";
import { BanknoteIcon, CheckCircle2Icon, RefreshCwIcon, ScanEyeIcon, SmartphoneIcon } from "lucide-react";
import PayScreen from "./PayScreen";
import PortalDialog from "./PortalDialog";
import { inputClass } from "./ApplicationForm";
import type { PartnerDelivery } from "../../frontApisRoute/delivery";
import { cedis } from "../../utils/delivery";
import { cleanReference, isReference, paidOnline, type DoorPayment, type PaymentWay } from "../../utils/doorPayment";

interface Props {
  delivery: PartnerDelivery; busy: boolean;
  onConfirm: (code: string, payment: DoorPayment | null) => void; onCheckPayment: () => void; onRefused: () => void; onClose: () => void;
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
const choiceClass = (chosen: boolean) =>
  `flex items-center gap-3 min-h-12 px-3 rounded-xl border text-ui-label cursor-pointer ${chosen ? "border-app-green bg-green-50 text-app-green" : "border-app-border text-zinc-700"}`;

export default function DeliverDialog({ delivery, busy, onConfirm, onCheckPayment, onRefused, onClose }: Props) {
  const [checked, setChecked] = useState(false);
  const [method, setMethod] = useState<PaymentWay | "">("");
  const [reference, setReference] = useState("");
  const [code, setCode] = useState("");
  const [showing, setShowing] = useState(false);
  const order = delivery.order;
  const account = order?.mobileMoney ?? null;
  const online = paidOnline(order);
  const paying = !online && !!order?.momoPending;
  const paid = online || (!paying && (method === "cash" || (method === "mobile-money" && isReference(reference))));
  const ways = [
    { value: "cash" as const, label: "Cash received", Icon: BanknoteIcon },
    ...(account ? [{ value: "mobile-money" as const, label: "Mobile money received", Icon: SmartphoneIcon }] : []),
  ];

  // The pay screen is beside the dialog, not inside it: React would pass its Escape and clicks on to the dialog.
  return (<>
    <PortalDialog title={`Deliver order #${order?.number ?? ""}`} confirmLabel={online ? "Delivered" : "Delivered and paid"} busy={busy} disabled={!checked || !paid || code.length !== 6}
      onClose={onClose} onConfirm={() => {
        if (online) onConfirm(code, null);
        else if (method) onConfirm(code, method === "cash" ? { method } : { method, reference: cleanReference(reference) });
      }}>
      <div className="space-y-5 mt-4">
        <Step number={1} title="Let the customer check the items" done={checked}>
          {order && <ul className="text-ui-body text-zinc-600 mb-2">{order.items.map((item, index) => <li key={index}>{item.quantity} × {item.name} ({item.unit})</li>)}</ul>}
          <label className={choiceClass(checked)}>
            <input type="checkbox" checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)} className="size-5 accent-app-green" />
            The customer checked the items
          </label>
        </Step>

        {online ? <Step number={2} title="Payment" done>
          <p className="flex items-start gap-2 rounded-xl bg-green-50 border border-green-200 px-3 py-2 text-ui-body text-green-800">
            <CheckCircle2Icon className="size-5 shrink-0" aria-hidden="true" />
            <span><strong>Paid by mobile money ({cedis(order?.total ?? 0)}).</strong> Do not take cash.</span>
          </p>
        </Step> : paying ? <Step number={2} title={`Payment: ${cedis(order?.total ?? 0)}`} done={false}>
          <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-ui-body text-amber-900">
            <strong>The customer is paying by mobile money on their phone.</strong> Wait for it, then check. To take cash instead, the customer cancels the payment on their order page first.
          </p>
          <button type="button" disabled={busy} onClick={onCheckPayment}
            className="mt-2 w-full min-h-12 px-3 rounded-xl border-2 border-amber-400 text-amber-900 text-ui-button font-semibold flex-center gap-2 hover:bg-amber-50">
            <RefreshCwIcon className="size-5 shrink-0" aria-hidden="true" />Check payment
          </button>
        </Step> : <Step number={2} title={`Take the payment: ${cedis(order?.total ?? 0)}`} done={paid}>
          <div role="radiogroup" aria-labelledby="door-step-2" className="space-y-2">
            {ways.map(({ value, label, Icon }) => (
              <label key={value} className={choiceClass(method === value)}>
                <input type="radio" name="door-payment" value={value} checked={method === value} disabled={busy} onChange={() => setMethod(value)} className="size-4 accent-app-green" />
                <Icon className="size-5 shrink-0" aria-hidden="true" />{label}
              </label>
            ))}
          </div>
          {account && <button type="button" disabled={busy} onClick={() => setShowing(true)}
            className="mt-2 w-full min-h-12 px-3 py-2 rounded-xl border-2 border-app-green text-app-green text-ui-button font-semibold flex-center gap-2 hover:bg-green-50">
            <ScanEyeIcon className="size-5 shrink-0" aria-hidden="true" />No cash? Show where to pay
          </button>}
          {!account && <p className="text-ui-caption text-app-text-light mt-2">Only cash for now. Never take mobile money on your own number.</p>}
          {account && method === "mobile-money" && (
            <div className="mt-3 rounded-xl bg-app-cream p-3">
              <label htmlFor="door-reference" className="block text-ui-label font-medium text-app-green mb-1.5">Transaction ID from the customer's message</label>
              <input id="door-reference" value={reference} maxLength={60} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={busy}
                onChange={(event) => setReference(event.target.value)} className={inputClass} placeholder="e.g. 12345678901" aria-describedby="door-reference-hint" />
              <p id="door-reference-hint" className="text-ui-caption text-app-text-light mt-1.5">The office checks this ID, then the customer gets their receipt. Not sure the money arrived? Call GreenFarm before you finish.</p>
            </div>
          )}
        </Step>}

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
