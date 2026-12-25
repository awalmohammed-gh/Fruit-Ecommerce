/**
 * PricingMethod: how a delivery fee is worked out, and the settings of the method being looked at. Module:
 * pages/admin/delivery/pricing.
 * Fixed Fee: the standard fee everywhere. Zone-Based: each route's own price (RouteForm adds one). Distance-Based: a
 * starting fee and an amount for each kilometre between the shop's town and the customer's.
 * Props: prices, canWrite (the method and its prices), canRoute (adding a route), onSaved. State: the method being looked at and the distance prices as typed. Looking at a method
 * changes nothing; "Use …" makes it the one customers are charged by.
 */
import { useState } from "react";
import { CheckIcon, CoinsIcon, LoaderCircleIcon, MapPinIcon, PencilIcon, PlusIcon, RouteIcon, type LucideIcon } from "lucide-react";
import { Notice } from "../../../../components/admin/States";
import type { DeliveryMethod, DeliveryPrices } from "../../../../frontApisRoute/deliveryRates";
import { amount, METHOD_LABEL } from "../../lib/deliveryPricing";
import { money } from "../../lib/format";
import MoneyField from "./MoneyField";
import RouteForm from "./RouteForm";
import StandardFeeDialog from "./StandardFeeDialog";
import { useSaveCharges } from "./useSaveCharges";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./pricing.module.css";

const METHODS: { value: DeliveryMethod; icon: LucideIcon; text: string }[] = [
  { value: "fixed", icon: CoinsIcon, text: "One flat fee for each product, wherever it goes." },
  { value: "zone", icon: MapPinIcon, text: "Different fees for the areas and routes you choose." },
  { value: "distance", icon: RouteIcon, text: "A fee that grows with every kilometre." },
];
const SETTINGS: Record<DeliveryMethod, { title: string; text: string }> = {
  fixed: { title: "Fixed Fee Settings", text: "Every customer in Ghana pays the standard fee." },
  zone: { title: "Zone and Route Prices", text: "Give a pickup place and a delivery area their own price. The most exact route wins." },
  distance: { title: "Distance Prices", text: "Measured from the shop's town to the customer's town, about as far as the road goes." },
};
/** The distance used in the example under the distance prices. */
const EXAMPLE_KM = 20;

export default function PricingMethod({ prices, canWrite, canRoute, onSaved }: { prices: DeliveryPrices; canWrite: boolean; canRoute: boolean; onSaved: () => void }) {
  const { settings } = prices;
  const [method, setMethod] = useState(settings.method);
  const [base, setBase] = useState(String(settings.distanceBase));
  const [perKm, setPerKm] = useState(String(settings.distancePerKm));
  const [changingFee, setChangingFee] = useState(false);
  const { save, saving, error } = useSaveCharges(settings, onSaved);
  const distanceBase = amount(base, 1000), distancePerKm = amount(perKm, 100);
  const distance = distanceBase !== null && distancePerKm !== null ? { distanceBase, distancePerKm } : null;
  const inUse = method === settings.method;
  const distanceChanged = !!distance && (distanceBase !== settings.distanceBase || distancePerKm !== settings.distancePerKm);
  const wait = saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />;
  const changeFee = canWrite && <button type="button" className={styles.link} onClick={() => setChangingFee(true)}><PencilIcon aria-hidden="true" /> Change</button>;

  return (
    <>
      <section className={styles.panel} aria-labelledby="pricing-method">
        <h2 id="pricing-method">Delivery Pricing Method</h2>
        <p>Choose how the delivery fee of a customer's order is worked out.</p>
        <div role="radiogroup" aria-labelledby="pricing-method" className={styles.methods}>
          {METHODS.map(({ value, icon: Icon, text }) => (
            <label key={value} className={styles.method}>
              <input type="radio" name="pricing-method" checked={method === value} onChange={() => setMethod(value)} />
              <span className={styles.methodIcon} aria-hidden="true"><Icon /></span>
              <i aria-hidden="true"><CheckIcon /></i>
              <b>{METHOD_LABEL[value]}</b>
              <small>{text}</small>
              {settings.method === value && <em>In use</em>}
            </label>
          ))}
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="pricing-settings">
        <h2 id="pricing-settings">{SETTINGS[method].title}</h2>
        <p>{SETTINGS[method].text}</p>
        {method === "zone" && canRoute && <RouteForm prices={prices} onSaved={onSaved} footer={({ saving: adding, ready, existing }) => (
          <button type="submit" className={`${ui.button} ${styles.add}`} disabled={!ready}>{adding ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <PlusIcon aria-hidden="true" />} {existing ? "Update this route" : "Add to route list"}</button>)} />}
        {method !== "distance" && <p className={styles.standard}><CoinsIcon aria-hidden="true" /> <span>{method === "zone" ? "Everywhere else" : "Everywhere"}: <b>{money(settings.deliveryFee)}</b> for each product {changeFee}</span></p>}
        {method === "distance" && <>
          <div className={styles.distance}>
            <MoneyField label="Starting fee (GH₵)" value={base} max={1000} disabled={!canWrite || saving} onChange={setBase} />
            <MoneyField label="For each kilometre (GH₵)" value={perKm} max={100} disabled={!canWrite || saving} onChange={setPerKm} />
          </div>
          {distance && <p className={styles.standard}><RouteIcon aria-hidden="true" /> <span>{EXAMPLE_KM} km costs {money(distance.distanceBase)} + {EXAMPLE_KM} × {money(distance.distancePerKm)} = <b>{money(distance.distanceBase + EXAMPLE_KM * distance.distancePerKm)}</b> for each product</span></p>}
          {inUse && canWrite && <button type="button" className={`${ui.button} ${ui.primary}`} disabled={saving || !distanceChanged} onClick={() => save(distance!)}>{wait} Save distance prices</button>}
        </>}
        {!inUse && <div className={styles.use}>
          <span>Customers are charged by <b>{METHOD_LABEL[settings.method]}</b> now.</span>
          {canWrite && <button type="button" className={`${ui.button} ${ui.primary}`} disabled={saving || (method === "distance" && !distance)} onClick={() => save({ method, ...(method === "distance" && distance) })}>{wait} Use {METHOD_LABEL[method]}</button>}
        </div>}
        {error && <Notice tone="error">{error}</Notice>}
      </section>
      {changingFee && <StandardFeeDialog settings={settings} onClose={() => setChangingFee(false)} onSaved={onSaved} />}
    </>
  );
}
