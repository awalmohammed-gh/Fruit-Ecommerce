/**
 * A delivery partner's delivery details (/delivery-partner/deliveries/:id). Shows customer contact and address only
 * when supplied for active delivery work. Phase 11: an independent seller's order shows "Collect from" first, with
 * the seller's pickup location, directions, phone and a maps link (sent by the API only while the delivery is
 * current); GreenFarm's own orders leave the GreenFarm store as before.
 * At the door, while the customer's money isn't in yet, the page refreshes every 5 seconds, so a mobile money payment on
 * their order page shows here without a tap.
 */
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeftIcon, CheckIcon, MapPinIcon, MessageSquareTextIcon, NavigationIcon, PackageIcon, PhoneIcon, StoreIcon, WalletIcon } from "lucide-react";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import { MomoStatus, PrimaryAction, SecondaryActions } from "../../components/Delivery/DeliveryCard";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";
import { riderLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { usePartnerAuth } from "../../context/PartnerAuthContext";
import StatusBadge from "../../components/Delivery/StatusBadge";
import DeliverySteps from "../../components/Delivery/DeliverySteps";
import { ErrorCard, LoadingCards } from "../../components/Delivery/States";
import { useDeliveryActions } from "../../components/Delivery/useDeliveryActions";
import { awaitingPayment, paymentText, tripDue } from "../../utils/doorPayment";
import { cedis, deliveryDirections, deliveryStatusLabel, shortDate, time } from "../../utils/delivery";


function Section({ icon: Icon, title, children }: { icon: typeof MapPinIcon; title: string; children: ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-app-border/60 p-4">
      <h2 className="flex items-center gap-2 text-ui-card text-[#0c3a24] mb-2"><Icon className="size-4 shrink-0 text-app-text-light" aria-hidden="true" />{title}</h2>
      {children}
    </section>
  );
}

// One delivery: where to go, who to call, what to collect, and the next step.
export default function DeliveryDetail() {
  const { id = "" } = useParams();
  const [version, setVersion] = useState(0);
  // Scoped to the delivery, so another delivery's customer details are never shown under this one.
  const result = useResource(`partner-delivery:${id}:${version}`, () => deliveryApi.get(id), id || null);
  const actions = useDeliveryActions(() => setVersion((value) => value + 1));
  const delivery = result.data?.delivery;
  const order = delivery?.order;
  useVisiblePolling(result.reload, 5_000, !!delivery && awaitingPayment(delivery));
  // Given to another rider or changed by the office: shows within seconds.
  const { partner } = usePartnerAuth();
  useLiveChanges(riderLive(partner?._id), "deliveries", result.reload);

  const back = <Link to="/delivery-partner/deliveries" className="inline-flex min-h-10 items-center gap-1.5 text-ui-button font-semibold text-app-green hover:underline"><ArrowLeftIcon className="size-4" aria-hidden="true" /> All deliveries</Link>;
  if (result.error && !delivery) return <div className="space-y-4">{back}<ErrorCard message={result.error} onRetry={() => setVersion((value) => value + 1)} /></div>;
  if (!delivery || !order) return <div className="space-y-4">{back}<LoadingCards count={2} /></div>;

  const { address, recipient } = order;
  // One payment for every part of a trip: the amount to collect is the trip's, as on the other pages.
  const trip = order.trip && order.trip.parts.length > 1 ? order.trip : null;
  const mapsUrl = deliveryDirections(address);
  const open = delivery.status === "Assigned" || delivery.status === "Accepted" || delivery.status === "Picked Up" || delivery.status === "On The Way";

  return (
    <div className="space-y-4">
      {back}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-ui-card font-semibold text-app-green">Order #{order.number}</p>
          <p className="text-ui-caption text-app-text-light">Assigned {shortDate(delivery.assignedAt)}, {time(delivery.assignedAt)}</p>
        </div>
        <StatusBadge status={delivery.status} />
      </div>

      {/* Progress through the steps, with the time each one happened */}
      {open || delivery.status === "Delivered" ? (
        <DeliverySteps status={delivery.status} />
      ) : (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-ui-body text-red-800">{deliveryStatusLabel(delivery.status)}{delivery.failureReason ? `: ${delivery.failureReason}` : ""}</p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
      <div className="space-y-4 min-w-0">
      {open && order.pickup && <Section icon={StoreIcon} title={`Collect from ${order.pickup.name}`}>
        <p className="text-ui-body text-zinc-900 font-medium">{order.pickup.address || "Ask the seller for their address"}</p>
        <p className="text-zinc-700">{[order.pickup.city, order.pickup.region].filter(Boolean).join(", ")}</p>
        <dl className="mt-3 space-y-1 text-ui-body">
          {order.pickup.digitalAddress && <div className="flex gap-2"><dt className="text-app-text-light w-32 shrink-0">GhanaPost GPS</dt><dd className="font-mono text-zinc-800">{order.pickup.digitalAddress}</dd></div>}
          {order.pickup.directions && <div className="flex gap-2"><dt className="text-app-text-light w-32 shrink-0">Directions</dt><dd className="text-zinc-800 whitespace-pre-wrap">{order.pickup.directions}</dd></div>}
        </dl>
        <div className="mt-2 flex flex-wrap gap-x-4">
          {order.pickup.phone && <a href={`tel:${order.pickup.phone}`} className="inline-flex min-h-10 items-center gap-1.5 text-ui-button font-semibold text-app-green hover:underline tabular-nums"><PhoneIcon className="size-4" aria-hidden="true" /> Call the seller</a>}
          <a href={deliveryDirections({ line1: order.pickup.address, line2: "", city: order.pickup.city, region: order.pickup.region, digitalAddress: order.pickup.digitalAddress, landmark: "" })} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-ui-button font-semibold text-app-green hover:underline">
            <NavigationIcon className="size-4" aria-hidden="true" /> Open in Maps
          </a>
        </div>
        <p className="mt-2 text-ui-caption text-app-text-light">Give the seller the order number #{order.number} when you collect it.</p>
      </Section>}
      {open && recipient.name && <Section icon={PhoneIcon} title="Customer">
        <p className="font-semibold text-zinc-900 text-ui-card">{recipient.name}</p>
        {recipient.phone && (
          <a href={`tel:${recipient.phone}`} className="mt-2 flex items-center justify-center gap-2 h-12 rounded-xl bg-app-cream text-app-green font-semibold tabular-nums hover:bg-app-cream-dark">
            <PhoneIcon className="size-4" aria-hidden="true" /> Call {recipient.phone}
          </a>
        )}
      </Section>}

      {order.deliveryInstructions && <Section icon={MessageSquareTextIcon} title="Delivery instructions"><p className="text-zinc-800 whitespace-pre-wrap">{order.deliveryInstructions}</p></Section>}
      {open && (address.line1 || address.digitalAddress) && <Section icon={MapPinIcon} title="Delivery address">
        <p className="text-ui-body text-zinc-900 font-medium">{[address.line1, address.line2].filter(Boolean).join(", ")}</p>
        <p className="text-zinc-700">{[address.city, address.region].filter(Boolean).join(", ")}</p>
        <dl className="mt-3 space-y-1 text-ui-body">
          {address.digitalAddress && <div className="flex gap-2"><dt className="text-app-text-light w-32 shrink-0">GhanaPost GPS</dt><dd className="font-mono text-zinc-800">{address.digitalAddress}</dd></div>}
          {address.landmark && <div className="flex gap-2"><dt className="text-app-text-light w-32 shrink-0">Landmark</dt><dd className="text-zinc-800">{address.landmark}</dd></div>}
        </dl>
        <a href={mapsUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-ui-button font-semibold text-app-green hover:underline">
          <NavigationIcon className="size-4" aria-hidden="true" /> Open in Maps
        </a>
      </Section>}

      {delivery.notes && (
        <Section icon={MessageSquareTextIcon} title="Delivery notes">
          <p className="text-ui-body text-zinc-800">{delivery.notes}</p>
        </Section>
      )}

      <Section icon={PackageIcon} title={`Items (${order.items.reduce((sum, item) => sum + item.quantity, 0)})`}>
        <ul className="space-y-1 text-ui-body">
          {order.items.map((item, index) => (
            <li key={index} className="flex justify-between gap-3"><span className="text-zinc-800">{item.name} <span className="text-app-text-light">· {item.unit}</span></span><span className="font-semibold">×{item.quantity}</span></li>
          ))}
        </ul>
      </Section>

      {delivery.history.length > 0 && (
        <Section icon={CheckIcon} title="Updates">
          <ol className="space-y-2 text-ui-body">
            {[...delivery.history].reverse().map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="flex gap-3">
                <span className="text-app-text-light tabular-nums w-12 shrink-0">{time(entry.at)}</span>
                <span className="text-zinc-800"><strong className="font-semibold">{deliveryStatusLabel(entry.status)}</strong>{entry.note ? ` · ${entry.note}` : ""}</span>
              </li>
            ))}
          </ol>
        </Section>
      )}

      </div>
      <aside className="space-y-4 min-w-0 lg:sticky lg:top-20">
      <Section icon={WalletIcon} title="Payment">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-ui-body text-zinc-700">{order.isPaid ? order.payment?.reference ? `Transaction ID ${order.payment.reference}` : "Payment" : order.mobileMoney ? "Cash or mobile money" : "Cash"}</p>
            <p className={`text-ui-body font-semibold ${order.isPaid ? "text-green-700" : "text-app-orange-dark"}`}>{order.isPaid ? paymentText(order) : trip ? `Collect once, for all ${trip.parts.length} parts` : "Not paid yet: collect on arrival"}</p>
          </div>
          <p className="text-ui-card font-semibold text-zinc-900 tabular-nums">{cedis(open && !order.isPaid ? tripDue(order.total, trip) : order.total)}</p>
        </div>
        <div className="mt-3 empty:hidden"><MomoStatus delivery={delivery} actions={actions} /></div>
      </Section>

      {/* The next step: pinned above the phone navigation, or in the sticky side column on desktop */}
      {open && (
        <div className="sticky bottom-20 z-20 lg:static bg-white/95 backdrop-blur rounded-2xl border border-app-border/60 shadow-lg lg:shadow-sm p-3 space-y-1">
          <PrimaryAction delivery={delivery} actions={actions} />
          <div className="flex flex-wrap justify-center gap-1"><SecondaryActions delivery={delivery} actions={actions} /></div>
        </div>
      )}
      </aside>
      </div>
      {actions.dialogs}
    </div>
  );
}
