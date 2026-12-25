/**
 * FeeCalculator: what one delivery costs, asked from the server, which uses the same rules as a real order. Module:
 * pages/admin/delivery/pricing. Props: prices. State: the method tried (nothing is changed by it), where from, where to.
 * API: GET /api/admin/delivery/estimate.
 */
import { useState } from "react";
import { CalculatorIcon } from "lucide-react";
import { deliveryRatesApi, type DeliveryMethod, type DeliveryPrices } from "../../../../frontApisRoute/deliveryRates";
import { useResource } from "../../../../hooks/useResource";
import { areaValue, endsFrom, METHOD_LABEL, pickupValue, reason } from "../../lib/deliveryPricing";
import { money } from "../../lib/format";
import { AreaPicker, PickupPicker } from "./PlacePickers";
import Truck from "./Truck";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./pricing.module.css";

export default function FeeCalculator({ prices }: { prices: DeliveryPrices }) {
  const { settings, rates, sellers, towns } = prices;
  const [method, setMethod] = useState(settings.method);
  const [pickup, setPickup] = useState(pickupValue({ seller: sellers[0]!._id }));
  const home = sellers[0]!.region!;
  const [area, setArea] = useState(areaValue({ toRegion: home, town: towns[home]?.[0] ?? "" }));
  // A saved change is a new version of the charges or of a route, so the answer is asked for again.
  const answer = useResource(`delivery-estimate:${method}:${pickup}:${area}:${settings.version}:${rates.length}:${rates[0]?.updatedAt}`, () => deliveryRatesApi.estimate(endsFrom(pickup, area), method));
  const estimate = answer.data?.estimate;
  const route = rates.find((rate) => rate._id === estimate?.route);

  return (
    <section className={styles.calculator} aria-labelledby="fee-calculator">
      <header><span aria-hidden="true"><CalculatorIcon /></span><div><h2 id="fee-calculator">Delivery Fee Calculator</h2><p>See what a delivery costs with your current settings.</p></div></header>
      <div className={ui.field}>
        <label className={ui.label} htmlFor="calculator-method">Pricing method</label>
        <select id="calculator-method" className={ui.select} value={method} onChange={(event) => setMethod(event.target.value as DeliveryMethod)}>
          {(Object.keys(METHOD_LABEL) as DeliveryMethod[]).map((value) => <option key={value} value={value}>{METHOD_LABEL[value]}{value === settings.method ? " (in use)" : ""}</option>)}
        </select>
      </div>
      <PickupPicker label="Pickup location" prices={prices} value={pickup} onChange={setPickup} />
      <AreaPicker label="Delivery area" prices={prices} value={area} onChange={setArea} />
      <div className={styles.answer} role="status" aria-busy={answer.loading} data-stopped={estimate && !estimate.available ? "" : undefined}>
        <h3>Estimated Delivery Fee</h3>
        {answer.error ? <p>{answer.error} <button type="button" className={styles.link} onClick={answer.reload}>Try again</button></p> : !estimate ? <strong className={styles.answerWait}>…</strong> : <>
          <strong>{estimate.available ? money(estimate.fee) : "Not delivered"}</strong>
          {estimate.available && <small>for each different product</small>}
          <p>{reason(estimate, settings, route, money)}</p>
          {estimate.available && (!settings.feeEnabled ? <p><b>Not charged now:</b> delivery collection is off.</p> : settings.freeDeliveryEnabled && <p>Free when the order is above {money(settings.freeDeliveryOver)}.</p>)}</>}
        <Truck />
      </div>
    </section>
  );
}
