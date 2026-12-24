import { Link } from "react-router-dom";
/**
 * A delivery partner's delivery card and its actions (the dashboard and delivery lists). Phase 11: an independent
 * seller's order says where to collect it ("Collect from") above the customer's address.
 * Mobile money at the door (only when GreenFarm has Paystack switched on) is asked for in DeliverDialog; MomoStatus then
 * says whether the request is waiting for the customer or paid, with "Check payment".
 */
import { ArrowRightIcon, CheckCircle2Icon, ChevronRightIcon, ClockIcon, LoaderCircleIcon, MapPinIcon, MessageSquareTextIcon, PhoneIcon, RefreshCwIcon, SmartphoneIcon, StoreIcon } from "lucide-react";
import type { PartnerDelivery } from "../../frontApisRoute/delivery";
import { NEXT_ACTION, cedis, time } from "../../utils/delivery";
import { paidOnline, paymentText, tripDue } from "../../utils/doorPayment";
import { tripStepLabel } from "../../utils/oneCheckout";
import { partHoldingUp } from "../../utils/riderRun";
import StatusBadge from "./StatusBadge";
import type { useDeliveryActions } from "./useDeliveryActions";

type Actions = Pick<ReturnType<typeof useDeliveryActions>, "working" | "next" | "checkPayment" | "decline" | "fail">;

/**
 * Mobile money through Paystack: paid (take no cash), or a request waiting for the customer (wait, then check).
 * Nothing otherwise.
 */
export function MomoStatus({ delivery, actions }: { delivery: PartnerDelivery; actions: Actions }) {
  const order = delivery.order;
  if (paidOnline(order)) return (
    <p role="status" className="flex items-start gap-2 rounded-xl bg-green-50 border border-green-200 px-3 py-2 text-ui-body text-green-800">
      <CheckCircle2Icon className="size-5 shrink-0" aria-hidden="true" />
      <span><strong>Paid by mobile money.</strong> Do not take cash. Hand over the items and ask for the delivery code.</span>
    </p>
  );
  if (!order?.momoPending || delivery.status !== "On The Way") return null;
  const busy = actions.working === delivery._id;
  return (
    <div role="status" className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-ui-body text-amber-900 space-y-2">
      <p className="flex items-start gap-2"><SmartphoneIcon className="size-5 shrink-0" aria-hidden="true" />
        <span><strong>A mobile money request is waiting.</strong> Wait for the customer to approve it on their phone, or open Delivered to cancel it. Don't take cash meanwhile.</span></p>
      <button type="button" onClick={() => { void actions.checkPayment(delivery); }} disabled={busy}
        className="w-full min-h-11 rounded-xl bg-white border border-amber-300 text-ui-button font-semibold text-amber-900 flex-center gap-2 disabled:opacity-60">
        <RefreshCwIcon className={`size-4 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />Check payment
      </button>
    </div>
  );
}

/** Secondary options for each status. Only what fits the current step is shown. */
export function SecondaryActions({ delivery, actions }: { delivery: PartnerDelivery; actions: Actions }) {
  const busy = actions.working === delivery._id;
  const linkClass = "h-11 px-3 rounded-xl text-ui-button font-semibold disabled:opacity-50";
  if (delivery.status === "Assigned") {
    return <button type="button" onClick={() => actions.decline(delivery)} disabled={busy} className={`${linkClass} text-zinc-600 hover:bg-zinc-100`}>Decline</button>;
  }
  if (!NEXT_ACTION[delivery.status]) return null;
  return (
    <>
      {delivery.status === "On The Way" && (
        <button type="button" onClick={() => actions.fail(delivery, "Customer unreachable")} disabled={busy} className={`${linkClass} text-red-700 hover:bg-red-50`}>Customer unreachable</button>
      )}
      <button type="button" onClick={() => actions.fail(delivery)} disabled={busy} className={`${linkClass} text-red-700 hover:bg-red-50`}>Report failed delivery</button>
    </>
  );
}

/**
 * The one button that moves this delivery forward; `label` replaces its words. A collected part of a trip that still
 * waits for another part says what is missing instead, since the server refuses to let it leave alone.
 */
export function PrimaryAction({ delivery, actions, className, label }: { delivery: PartnerDelivery; actions: Actions; className?: string; label?: string }) {
  const action = NEXT_ACTION[delivery.status];
  if (!action) return null;
  const waitingFor = partHoldingUp(delivery);
  if (waitingFor) return (
    <p role="status" className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-ui-body font-medium text-amber-900">
      <StoreIcon className="size-5 shrink-0" aria-hidden="true" />{waitingFor}
    </p>
  );
  const busy = actions.working === delivery._id;
  const buttonClass = className ?? "w-full h-12 rounded-xl bg-app-green text-white text-ui-button font-semibold flex-center gap-2 hover:bg-app-green-light active:scale-[0.99] disabled:opacity-60";
  return (
    <button type="button" onClick={() => actions.next(delivery)} disabled={busy} className={buttonClass}>
      {busy ? <LoaderCircleIcon className="size-5 animate-spin" aria-hidden="true" />
        : action.next === "Delivered" ? <CheckCircle2Icon className="size-5" aria-hidden="true" /> : <ArrowRightIcon className="size-5" aria-hidden="true" />}
      {label ?? action.label}
    </button>
  );
}

// A delivery as a card: who, where, how they pay, and the next thing to do.
export default function DeliveryCard({ delivery, actions, highlight = false }: { delivery: PartnerDelivery; actions: Actions; highlight?: boolean }) {
  const order = delivery.order;
  if (!order) return null;
  const { address, recipient } = order;
  // Several sellers' parts of one checkout, collected one by one and delivered together.
  const trip = order.trip && order.trip.parts.length > 1 ? order.trip : null;

  return (
    <article className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${highlight ? "border-app-green/40 ring-1 ring-app-green/20" : "border-app-border/60"}`} aria-labelledby={`delivery-${delivery._id}`}>
      <header className="px-4 pt-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`delivery-${delivery._id}`} className="font-semibold text-app-green">
            <Link to={`/delivery-partner/deliveries/${delivery._id}`} className="hover:underline">Order #{order.number}</Link>
          </h3>
          <p className="text-ui-caption text-app-text-light flex items-center gap-1 mt-0.5"><ClockIcon className="size-3" aria-hidden="true" /> Assigned {time(delivery.assignedAt)}</p>
          {trip && <p className="mt-1 inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-ui-caption font-semibold text-amber-900">{tripStepLabel(Math.max(0, trip.parts.findIndex((part) => part._id === order._id)), trip.parts.length)}</p>}
        </div>
        <StatusBadge status={delivery.status} />
      </header>

      <div className="px-4 py-3 space-y-3">
        {order.pickup && <div className="flex items-start gap-2.5 rounded-xl bg-app-cream px-3 py-2">
          <StoreIcon className="size-5 text-app-green shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 text-ui-body">
            <p className="text-zinc-900 font-medium">Collect from {order.pickup.name}</p>
            <p className="text-zinc-600">{[order.pickup.address, order.pickup.city].filter(Boolean).join(", ") || "See the delivery details"}</p>
          </div>
        </div>}
        <div className="flex items-center justify-between gap-3">
          <p className="font-semibold text-zinc-900 min-w-0 truncate">{recipient.name}</p>
          {recipient.phone && (
            <a href={`tel:${recipient.phone}`} className="shrink-0 inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-app-cream text-app-green text-ui-button font-semibold tabular-nums hover:bg-app-cream-dark">
              <PhoneIcon className="size-4" aria-hidden="true" /> {recipient.phone}
            </a>
          )}
        </div>

        <div className="flex items-start gap-2.5">
          <MapPinIcon className="size-5 text-app-orange shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 text-ui-body">
            <p className="text-zinc-900 font-medium">{[address.line1, address.line2].filter(Boolean).join(", ")}</p>
            <p className="text-zinc-600">{[address.city, address.region].filter(Boolean).join(", ")}</p>
            {address.digitalAddress && <p className="text-ui-caption font-mono text-zinc-600 mt-0.5">GPS {address.digitalAddress}</p>}
          </div>
        </div>

        {delivery.notes && (
          <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-ui-body text-amber-900">
            <MessageSquareTextIcon className="size-4 shrink-0 mt-0.5" aria-hidden="true" />{delivery.notes}
          </p>
        )}

        <p className="text-ui-body text-zinc-600">
          Payment · <span className={order.isPaid ? "font-semibold text-green-700" : "font-semibold text-app-orange-dark"}>{order.isPaid ? paymentText(order) : trip ? `Collect ${cedis(tripDue(order.total, trip))} once, for all ${trip.parts.length} parts` : `Collect ${cedis(order.total)}`}</span>
        </p>
        <MomoStatus delivery={delivery} actions={actions} />
      </div>

      <footer className="px-4 pb-4 space-y-1">
        <PrimaryAction delivery={delivery} actions={actions} />
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex flex-wrap gap-1 -ml-3"><SecondaryActions delivery={delivery} actions={actions} /></div>
          <Link to={`/delivery-partner/deliveries/${delivery._id}`} className="h-11 inline-flex items-center gap-0.5 text-ui-button font-semibold text-app-green hover:underline">
            Details <ChevronRightIcon className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </footer>
    </article>
  );
}
