/**
 * MomoPay: paying by mobile money on the order page, through Paystack (backend/services/paystack.ts). Module:
 * components/OrderTracking; on OrderTracking: above the delivery code, and at the very top of the page, in green with a
 * thick border, once the customer can pay (the rider is at the door) or a payment is open, so it can't be missed.
 *
 * Before the rider asks for mobile money it only says how. Once they have (they chose Mobile money at the door): "Pay with mobile money" opens Paystack's
 * own secure page (mobile money only), or the customer pays the rider in cash. While a payment is open it says to
 * approve it on the phone, with "Check payment", "Open the payment page again" and "Pay cash instead". When Paystack
 * sends the customer back (?momo=<reference> in the address) the payment is checked once at once.
 * The server decides everything again; this only shows what it says (order.momo).
 * Props: order, onChanged (reload the order).
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BanknoteIcon, ExternalLinkIcon, LoaderCircleIcon, RefreshCwIcon, SmartphoneIcon } from "lucide-react";
import toast, { errorMessage } from "../toast/toast";
import ConfirmDialog from "../common/ConfirmDialog";
import { ordersApi, type MomoState } from "../../frontApisRoute/orders";
import { isPaymentPage } from "../../utils/doorPayment";
import type { Order } from "../../types";

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });
type Work = "pay" | "check" | "cancel" | null;

/** How a check's answer is shown: good news in green, the rest as information. */
function tell(state: MomoState, message: string) {
  if (!message) return;
  if (state === "paid") toast.success(message, { duration: 6000 });
  else if (state === "failed" || state === "problem") toast.warning(message, { duration: 7000 });
  else toast.info(message, { duration: 6000 });
}

export function MomoPay({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const [working, setWorking] = useState<Work>(null);
  const [confirmingCash, setConfirmingCash] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const returned = useRef(false);
  const momo = order.momo;

  const check = async (quiet = false) => {
    setWorking("check");
    try {
      const { state, message } = await ordersApi.momoCheck(order._id);
      if (!quiet || state !== "none") tell(state, message);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't check the payment. Try again."));
    } finally {
      setWorking(null);
    }
  };

  // Back from Paystack's page: check once, then tidy the address so a refresh doesn't check again.
  const from = new URLSearchParams(location.search).get("momo");
  useEffect(() => {
    if (!from || returned.current) return;
    returned.current = true;
    navigate({ pathname: location.pathname, search: "" }, { replace: true, state: location.state });
    void check(true);
    // Once, when the page opens with ?momo=.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from]);

  if (!momo?.online) return null;

  const pay = async () => {
    setWorking("pay");
    try {
      const { authorizationUrl } = await ordersApi.momoPay(order._id);
      if (!isPaymentPage(authorizationUrl)) throw new Error("The payment page couldn't be opened. Pay the rider in cash.");
      window.location.assign(authorizationUrl);
    } catch (error) {
      toast.error(errorMessage(error, "The payment page couldn't be opened. Try again, or pay the rider in cash."));
      setWorking(null);
      onChanged();
    }
  };
  const payCash = async () => {
    setWorking("cancel");
    try {
      const { state, message } = await ordersApi.momoCancel(order._id);
      tell(state, message);
      setConfirmingCash(false);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't cancel the payment. Try again."));
    } finally {
      setWorking(null);
    }
  };

  const busy = working !== null;
  // Payable now, or a payment is open: the card stands out (it is also moved to the top of the page).
  const now = momo.canPay || momo.pending;
  const spin = (work: Work) => working === work ? <LoaderCircleIcon className="size-5 animate-spin" aria-hidden="true" /> : null;
  const primary = "w-full min-h-12 px-4 rounded-xl bg-app-green text-white text-ui-button font-semibold flex-center gap-2 hover:bg-app-green-light disabled:opacity-60";
  const secondary = "w-full min-h-11 px-4 rounded-xl border border-app-green text-app-green text-ui-button font-semibold flex-center gap-2 hover:bg-green-50 disabled:opacity-60";

  return (
    <section id="momo-pay" aria-labelledby="momo-pay-title"
      className={`scroll-mt-24 rounded-2xl p-5 shadow-sm ${now ? "bg-green-50 border-2 border-app-green ring-4 ring-green-100" : "bg-white border border-app-border/50"}`}>
      <h3 id="momo-pay-title" className={`mb-2 flex items-center gap-2 ${now ? "text-ui-section font-semibold text-gray-900" : "text-ui-card text-gray-700"}`}>
        <SmartphoneIcon className={`${now ? "size-5" : "size-4"} text-app-green`} aria-hidden="true" />
        {momo.canPay && !momo.pending ? <>Your rider is at your door: pay {money(order.total)}</> : <>Pay {money(order.total)}</>}
      </h3>

      {momo.pending ? <>
        <p role="status" className="text-ui-body text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
          <strong>Your mobile money payment is in progress.</strong> Approve it on your phone (check for a prompt or enter your PIN). This page updates by itself.
        </p>
        <div className="space-y-2">
          <button type="button" onClick={() => { void check(); }} disabled={busy} className={primary}>
            {spin("check") ?? <RefreshCwIcon className="size-5" aria-hidden="true" />}Check payment
          </button>
          <button type="button" onClick={() => { void pay(); }} disabled={busy} className={secondary}>
            {spin("pay") ?? <ExternalLinkIcon className="size-4" aria-hidden="true" />}Open the payment page again
          </button>
          <button type="button" onClick={() => setConfirmingCash(true)} disabled={busy} className="w-full min-h-11 text-ui-button font-semibold text-zinc-600 rounded-xl hover:bg-zinc-100">
            Pay the rider in cash instead
          </button>
        </div>
      </> : momo.canPay ? <>
        <p className="text-ui-body text-app-text-light mb-3">Check your items first, then pay.</p>
        <div className="space-y-2">
          <button type="button" onClick={() => { void pay(); }} disabled={busy} className={primary}>
            {spin("pay") ?? <SmartphoneIcon className="size-5" aria-hidden="true" />}Pay with mobile money
          </button>
          <p className="flex items-center justify-center gap-2 min-h-11 text-ui-body text-zinc-700">
            <BanknoteIcon className="size-5 text-app-green" aria-hidden="true" />or pay the rider in cash
          </p>
        </div>
        <p className="text-ui-caption text-app-text-light mt-2">Mobile money opens Paystack's secure page: MTN, Telecel or AirtelTigo. You get your receipt as soon as it is paid.</p>
      </> : (
        <p className="text-ui-body text-app-text-light">At your door: check your items and give the rider your code. Then pay in cash, or tell them you will pay by mobile money: the Pay button then appears here.</p>
      )}

      <ConfirmDialog open={confirmingCash} title="Pay in cash instead?" tone="primary"
        message="Your mobile money payment is stopped and the rider can take cash. If you have already approved it on your phone, don't pay twice: tap Check payment first."
        confirmLabel="Yes, pay cash" cancelLabel="Keep mobile money" busyLabel="Stopping…" busy={working === "cancel"}
        onConfirm={() => { void payCash(); }} onClose={() => setConfirmingCash(false)} />
    </section>
  );
}
