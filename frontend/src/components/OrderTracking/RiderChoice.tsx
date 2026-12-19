/**
 * RiderChoice: on the order tracking page, how the order reaches the customer while that can still change.
 * Module: components/OrderTracking; used by pages/OrderTracking.tsx. See the component's JSDoc below.
 * API: POST /api/orders/:id/pickup (ordersApi.choosePickup) and DELETE of it (ordersApi.cancelPickup). The server
 * decides whether a change is still allowed; this component only offers it while it looks possible.
 */
import { useState, type FormEvent } from "react";
import { BikeIcon, InfoIcon, Loader2Icon, MapPinIcon, PhoneIcon, StoreIcon, TruckIcon, UserIcon } from "lucide-react";
import type { Order } from "../../types";
import { ordersApi } from "../../frontApisRoute/orders";
import { useSiteContent } from "../../hooks/useSiteContent";
import toast, { errorMessage } from "../toast/toast";
import { isGreenFarmOrder, sellerName } from "../../utils/sellerGroups";
import ConfirmDialog from "../common/ConfirmDialog";

// Until a GreenFarm rider has the order, the customer can send their own rider to collect it (same rule as the API).
const BEFORE_RIDER = ["Order Placed", "Confirmed", "Packed"];
const field = "w-full px-4 py-3 text-ui-field bg-white rounded-xl border border-app-border focus:border-green-500 focus:ring-2 focus:ring-green-500/20 outline-none transition-all duration-300 disabled:opacity-60";
const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/**
 * How the order reaches the customer, while that can still change: delivery by a GreenFarm rider, or their own rider
 * collecting it from the store. Shows GreenFarm's "no rider free yet" message, and lets the customer tell GreenFarm
 * who is coming (name and phone) or go back to delivery.
 * Phase 11: only GreenFarm's own orders can be collected by the customer's rider (the API refuses the rest), so an
 * independent seller's order only explains that a GreenFarm rider collects it from the seller.
 */
export function RiderChoice({ order, onChange }: { order: Order; onChange: (order: Order) => void }) {
  const pickup = order.fulfilment === "pickup" ? order.pickup : null;
  const [editing, setEditing] = useState(false);
  const [riderName, setRiderName] = useState(pickup?.riderName ?? "");
  const [riderPhone, setRiderPhone] = useState(pickup?.riderPhone ?? "");
  const [saving, setSaving] = useState(false);
  // "Have GreenFarm deliver it instead" asks first: the customer's rider loses the order.
  const [confirmingDelivery, setConfirmingDelivery] = useState(false);
  const store = useSiteContent().data?.store;
  const storeAddress = store?.address || "Spintex Road, Accra, Ghana";

  const open = BEFORE_RIDER.includes(order.status) && !order.deliveryPartner;
  if (!open) return null;

  const startEditing = () => {
    setRiderName(pickup?.riderName ?? "");
    setRiderPhone(pickup?.riderPhone ?? "");
    setEditing(true);
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await ordersApi.choosePickup(order._id, { riderName: riderName.trim(), riderPhone: riderPhone.trim() });
      onChange(result.order);
      setEditing(false);
      toast.success(pickup ? "GreenFarm has your rider's new details" : "GreenFarm knows your rider is coming");
    } catch (error) {
      toast.error(errorMessage(error, "We couldn't tell GreenFarm about your rider"));
    } finally {
      setSaving(false);
    }
  };
  const backToDelivery = async () => {
    setSaving(true);
    try {
      const result = await ordersApi.cancelPickup(order._id);
      onChange(result.order);
      setEditing(false);
      toast.success("GreenFarm will deliver your order");
    } catch (error) {
      toast.error(errorMessage(error, "We couldn't change this order"));
    } finally {
      setSaving(false);
      setConfirmingDelivery(false);
    }
  };

  const form = (
    <form onSubmit={save} className="mt-4 space-y-3" aria-label="Your rider's details">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="pickup-rider-name" className="text-ui-label font-semibold text-gray-700 ml-1">Rider's name</label>
          <input id="pickup-rider-name" required maxLength={80} autoComplete="off" value={riderName} disabled={saving}
            onChange={(event) => setRiderName(event.target.value)} placeholder="e.g. Kwame Boateng" className={field} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="pickup-rider-phone" className="text-ui-label font-semibold text-gray-700 ml-1">Rider's phone</label>
          <input id="pickup-rider-phone" type="tel" required maxLength={25} autoComplete="off" inputMode="tel" value={riderPhone} disabled={saving}
            onChange={(event) => setRiderPhone(event.target.value)} placeholder="e.g. 020 765 4321" className={field} />
        </div>
      </div>
      <p className="text-ui-caption text-app-text-light">
        At GreenFarm ({storeAddress}), your rider gives your order number <strong>#{order.number}</strong> and the pickup code shown on this page,
        and pays {money(order.total)} in cash.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 bg-app-green text-white text-ui-button font-semibold rounded-xl hover:bg-green-800 disabled:opacity-50">
          {saving && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          {pickup ? "Save rider" : "Tell GreenFarm"}
        </button>
        <button type="button" disabled={saving} onClick={() => setEditing(false)} className="px-5 py-2.5 text-ui-button font-semibold rounded-xl border border-app-border text-gray-700 hover:bg-app-cream disabled:opacity-50">
          Cancel
        </button>
      </div>
    </form>
  );

  if (pickup) {
    return (
      <section aria-labelledby="rider-choice-heading" className="bg-white rounded-2xl p-5 shadow-sm border-2 border-app-green/30">
        <h2 id="rider-choice-heading" className="text-ui-card text-gray-800 flex items-center gap-2">
          <BikeIcon className="size-5 text-app-green" aria-hidden="true" />
          Your own rider is collecting this order
        </h2>
        {!editing && (
          <>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-ui-body text-gray-800">
              <span className="flex items-center gap-1.5"><UserIcon className="size-4 text-app-text-light" aria-hidden="true" />{pickup.riderName}</span>
              <a href={`tel:${pickup.riderPhone}`} className="flex items-center gap-1.5 hover:text-app-green"><PhoneIcon className="size-4 text-app-text-light" aria-hidden="true" />{pickup.riderPhone}</a>
            </div>
            <ol className="mt-4 space-y-2 text-ui-body text-app-text-light list-decimal pl-5">
              {order.status === "Order Placed" && <li>GreenFarm confirms your order. Your rider can collect it after that.</li>}
              <li>Your rider goes to GreenFarm: <span className="inline-flex items-center gap-1 text-gray-800"><MapPinIcon className="size-3.5" aria-hidden="true" />{storeAddress}</span>{store?.phone && <> (call <a className="underline" href={`tel:${store.phone}`}>{store.phone}</a>)</>}.</li>
              <li>They give your order number <strong className="text-gray-800">#{order.number}</strong> and the pickup code above.</li>
              <li>They pay {money(order.total)} in cash and take your groceries.</li>
            </ol>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={startEditing} disabled={saving} className="px-4 py-2 text-ui-button font-semibold rounded-xl border border-app-border text-gray-700 hover:bg-app-cream disabled:opacity-50">
                Change rider
              </button>
              <button type="button" onClick={() => setConfirmingDelivery(true)} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 text-ui-button font-semibold rounded-xl text-app-green hover:bg-app-green/10 disabled:opacity-50">
                <TruckIcon className="size-4" aria-hidden="true" />Have GreenFarm deliver it instead
              </button>
            </div>
          </>
        )}
        {editing && form}
        <ConfirmDialog open={confirmingDelivery} title="Have GreenFarm deliver it instead?"
          message="A GreenFarm rider will deliver this order. Your rider will no longer be able to collect it."
          confirmLabel="Deliver it instead" cancelLabel="Keep my rider" busyLabel="Changing…" tone="primary" busy={saving}
          onConfirm={() => { void backToDelivery(); }} onClose={() => setConfirmingDelivery(false)} />
      </section>
    );
  }

  const notice = order.riderNotice;
  // GreenFarm's own orders only; a GreenFarm rider collects an independent seller's order from the seller.
  const ownRider = isGreenFarmOrder(order);
  return (
    <section aria-labelledby="rider-choice-heading" className={`rounded-2xl p-5 shadow-sm border ${notice ? "bg-amber-50 border-amber-200" : "bg-white border-app-border/50"}`}>
      {notice ? (
        <>
          <h2 id="rider-choice-heading" className="text-ui-card text-amber-900 flex items-center gap-2">
            <InfoIcon className="size-5" aria-hidden="true" />
            No GreenFarm rider is free right now
          </h2>
          {notice.note && <p className="mt-2 text-ui-body text-amber-900"><strong>GreenFarm says:</strong> {notice.note}</p>}
          <p className="mt-2 text-ui-body text-amber-900/80">
            {ownRider ? "We'll assign a rider as soon as one is free. If you'd rather not wait, you can send your own rider to collect the order."
              : `We'll assign a rider as soon as one is free. They collect your order from ${sellerName(order)} and bring it to you.`}
          </p>
        </>
      ) : (
        <>
          <h2 id="rider-choice-heading" className="text-ui-card text-gray-800 flex items-center gap-2">
            <TruckIcon className="size-5 text-app-green" aria-hidden="true" />
            A GreenFarm rider will deliver this order
          </h2>
          <p className="mt-2 text-ui-body text-app-text-light">
            {ownRider ? "We'll let you know who it is once a rider is assigned. Prefer to send your own rider? They can collect it from our store."
              : `The rider collects it from ${sellerName(order)} and brings it to you. We'll let you know who it is once a rider is assigned.`}
          </p>
        </>
      )}
      {!ownRider ? null : editing ? form : (
        <button type="button" onClick={startEditing} className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 bg-app-green text-white text-ui-button font-semibold rounded-xl hover:bg-green-800">
          <StoreIcon className="size-4" aria-hidden="true" />My own rider will pick it up
        </button>
      )}
    </section>
  );
}
