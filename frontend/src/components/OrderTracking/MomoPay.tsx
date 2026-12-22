/**
 * MomoPay: how mobile money works at the door, on the customer's order page (backend/services/paystack.ts). Module:
 * components/OrderTracking; on OrderTracking: above the delivery code, and at the very top of the page, in green with a
 * thick border, while a request from the rider is waiting for the customer's approval, so it can't be missed.
 *
 * Customers never pay on this page (since 2026-12-22). There is no Pay button: at the door the rider sends a request to
 * the customer's phone, and the customer approves it in their phone's own prompt with their PIN. This card says so
 * beforehand, and while a request is waiting it says which number and network it went to (masked, 024•••••67), that
 * some networks first send a one-time code to read to the rider, and never to tell anyone the PIN. "Check payment" only
 * asks whether the request was approved (the page also updates by itself). A customer coming back from Paystack's page
 * after paying here before the change (?momo=<reference> in the address) is checked once.
 * The server decides everything again; this only shows what it says (order.momo).
 * Props: order, onChanged (reload the order).
 * An order travelling with other sellers' parts of the same checkout is paid once for all of them (dueAtDoor).
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BanknoteIcon, LoaderCircleIcon, RefreshCwIcon, ShieldCheckIcon, SmartphoneIcon } from "lucide-react";
import toast, { errorMessage } from "../toast/toast";
import { ordersApi, type MomoState } from "../../frontApisRoute/orders";
import { dueAtDoor, networkName } from "../../utils/doorPayment";
import type { Order } from "../../types";

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/** How a check's answer is shown: good news in green, the rest as information. */
function tell(state: MomoState, message: string) {
  if (!message) return;
  if (state === "paid") toast.success(message, { duration: 6000 });
  else if (state === "failed" || state === "problem") toast.warning(message, { duration: 7000 });
  else toast.info(message, { duration: 6000 });
}

export function MomoPay({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const [checking, setChecking] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const returned = useRef(false);
  const momo = order.momo;

  const check = async (quiet = false) => {
    setChecking(true);
    try {
      const { state, message } = await ordersApi.momoCheck(order._id);
      if (!quiet || state !== "none") tell(state, message);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't check the payment. Try again."));
    } finally {
      setChecking(false);
    }
  };

  // Back from Paystack's page (a payment started here before 2026-12-22): check once, then tidy the address.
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
  const request = momo.pending ? momo.request : null;
  const network = request ? networkName(request.network) : "";

  return (
    <section id="momo-pay" aria-labelledby="momo-pay-title"
      className={`scroll-mt-24 rounded-2xl p-5 shadow-sm ${momo.pending ? "bg-green-50 border-2 border-app-green ring-4 ring-green-100" : "bg-white border border-app-border/50"}`}>
      <h3 id="momo-pay-title" className={`mb-2 flex items-center gap-2 ${momo.pending ? "text-ui-section font-semibold text-gray-900" : "text-ui-card text-gray-700"}`}>
        <SmartphoneIcon className={`${momo.pending ? "size-5" : "size-4"} text-app-green`} aria-hidden="true" />
        {momo.pending ? <>Approve {money(dueAtDoor(order))} on your phone</> : <>Paying {money(dueAtDoor(order))} at your door</>}
      </h3>

      {momo.pending ? <>
        <p role="status" className="text-ui-body text-gray-800 mb-3">
          {request?.network
            ? <>Your rider sent a mobile money request to <strong className="whitespace-nowrap">{request.phone}</strong>{network && <> ({network})</>}. </>
            : <>A mobile money payment is waiting for you. </>}
          {request?.needsCode
            ? <>{network || "Your network"} sent you a one-time code: read it to your rider. Then approve the payment on your phone if asked.</>
            : <>Approve it in your phone's own prompt with your mobile money PIN. This page updates by itself.</>}
        </p>
        <button type="button" onClick={() => { void check(); }} disabled={checking}
          className="w-full min-h-12 px-4 rounded-xl bg-app-green text-white text-ui-button font-semibold flex-center gap-2 hover:bg-app-green-light disabled:opacity-60">
          {checking ? <LoaderCircleIcon className="size-5 animate-spin" aria-hidden="true" /> : <RefreshCwIcon className="size-5" aria-hidden="true" />}Check payment
        </button>
        <p className="text-ui-caption text-app-text-light mt-2">No prompt, or you'd rather pay cash? Tell your rider: they can cancel the request and send a new one, or take cash.</p>
      </> : <>
        <p className="text-ui-body text-app-text-light">Nothing is paid on this page. At your door, check your items and give the rider your code, then pay:</p>
        <ul className="mt-2 space-y-1.5 text-ui-body text-gray-800">
          <li className="flex items-start gap-2"><BanknoteIcon className="size-5 shrink-0 text-app-green" aria-hidden="true" />in cash, or</li>
          <li className="flex items-start gap-2"><SmartphoneIcon className="size-5 shrink-0 text-app-green" aria-hidden="true" />by mobile money (MTN, Telecel or AirtelTigo): the rider sends a request to your phone, and you approve it with your PIN.</li>
        </ul>
      </>}
      <p className="mt-3 flex items-start gap-2 text-ui-caption text-app-text-light">
        <ShieldCheckIcon className="size-4 shrink-0 text-app-green" aria-hidden="true" />
        Never tell anyone your PIN, not even the rider. GreenFarm never asks for it.
      </p>
    </section>
  );
}
