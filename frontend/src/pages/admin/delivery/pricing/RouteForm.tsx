/**
 * RouteForm: adds a route with its own price, or changes one. Module: pages/admin/delivery/pricing; on the page itself
 * (Zone-Based) and inside RouteDialog.
 * Props: prices, rate (the route being changed; its two ends are then fixed), id (when the save button is elsewhere),
 * children (more fields: the "delivers this route" switch), active, footer (gets what the button needs), onSaved.
 * Choosing two ends that already have a route changes that route, and the form says so before saving.
 * API: PUT /api/admin/delivery/rates.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import toast, { errorMessage } from "../../../../components/toast/toast";
import { Notice } from "../../../../components/admin/States";
import { deliveryRatesApi, type DeliveryPrices, type DeliveryRate } from "../../../../frontApisRoute/deliveryRates";
import { amount, areaValue, endsFrom, fromWords, pickupValue, savedRoute, toWords } from "../../lib/deliveryPricing";
import { money } from "../../lib/format";
import MoneyField from "./MoneyField";
import { AreaPicker, PickupPicker } from "./PlacePickers";
import styles from "./pricing.module.css";

interface RouteFormProps {
  prices: DeliveryPrices; rate?: DeliveryRate | null; id?: string; active?: boolean; disabled?: boolean; children?: ReactNode;
  footer: (state: { saving: boolean; ready: boolean; existing: boolean }) => ReactNode;
  onSaved: () => void;
}

export default function RouteForm({ prices, rate = null, id, active, disabled = false, children, footer, onSaved }: RouteFormProps) {
  const [pickup, setPickup] = useState(pickupValue(rate ? { seller: rate.seller?._id, fromRegion: rate.fromRegion } : { seller: prices.sellers[0]!._id }));
  const home = prices.sellers[0]!.region!;
  const [area, setArea] = useState(areaValue(rate ?? { toRegion: home, town: prices.towns[home]?.[0] ?? "" }));
  const [typed, setTyped] = useState(rate ? String(rate.fee) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = rate ?? savedRoute(prices.rates, pickup, area);
  const fee = amount(typed, 1000), delivered = active ?? current?.active ?? true;
  const ready = fee !== null && !saving && !(current && current.fee === fee && current.active === delivered);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (fee === null || !ready) return;
    setSaving(true);
    setError("");
    try {
      const { message, rate: saved } = await deliveryRatesApi.save({ ...endsFrom(pickup, area), fee, active: delivered });
      toast.success(`${message}: ${fromWords(saved)} to ${toWords(saved)}`);
      setTyped("");
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this route"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form id={id} onSubmit={save} className={styles.routeForm}>
      <fieldset disabled={disabled || saving}>
        {rate ? <p className={styles.ends}><b>{fromWords(rate)}</b> to <b>{toWords(rate)}</b>{rate.town && `, ${rate.toRegion}`}</p> : <>
          <PickupPicker label="Pickup area or shop" prices={prices} value={pickup} onChange={setPickup} />
          <AreaPicker label="Delivery area" prices={prices} value={area} onChange={setArea} /></>}
        <MoneyField label="Delivery fee (GH₵)" value={typed} max={1000} onChange={setTyped} />
      </fieldset>
      {children}
      {!rate && current && <Notice tone="info">This route is on the list already, at {money(current.fee)}{!current.active && ", marked as not delivered"}. Saving changes it.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {footer({ saving, ready, existing: !!current })}
    </form>
  );
}
