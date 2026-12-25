/**
 * Delivery Pricing Management (/admin/delivery/rates): how a delivery fee is worked out, the routes with their own price,
 * a calculator, and free delivery. Module: admin, delivery management.
 *
 * This file loads the prices and puts the parts of the page together; each part is in pages/admin/delivery/pricing:
 * PricingCards (the four numbers and switches), PricingMethod (fixed, by zone or by distance), FeeCalculator,
 * FreeDeliveryRule and RoutesTable. Words and small rules: lib/deliveryPricing.ts.
 *
 * Hooks: useResource (the prices; loaded again after every save), useAdminAuth (staff without delivery:write only look; the
 * server checks it again). API: frontApisRoute/deliveryRates.ts.
 * Every fee is worked out by the server, for each different product in an order. The parts start again from the saved values
 * whenever the charges change (their key is the version).
 */
import { InfoIcon, TruckIcon } from "lucide-react";
import { ErrorState, Notice } from "../../components/admin/States";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { deliveryRatesApi } from "../../frontApisRoute/deliveryRates";
import { useResource } from "../../hooks/useResource";
import DeliveryHero from "./delivery/DeliveryHero";
import FeeCalculator from "./delivery/pricing/FeeCalculator";
import FreeDeliveryRule from "./delivery/pricing/FreeDeliveryRule";
import PricingCards from "./delivery/pricing/PricingCards";
import PricingMethod from "./delivery/pricing/PricingMethod";
import RoutesTable from "./delivery/pricing/RoutesTable";
import { chargesWords } from "./lib/deliveryPricing";
import { date, money } from "./lib/format";
import styles from "./delivery/pricing/pricing.module.css";

export default function AdminDeliveryRates() {
  const { admin } = useAdminAuth();
  const canWrite = adminCan(admin, "delivery:write");
  const { data: prices, error, reload } = useResource("admin-delivery-rates", deliveryRatesApi.list);
  const settings = prices?.settings;
  const part = { canWrite, onSaved: reload };

  return (
    <div className={styles.page}>
      <DeliveryHero icon={TruckIcon} title="Delivery Pricing Management" text="Set how delivery fees are worked out, manage routes and coverage, and control free delivery." />
      {error && <ErrorState message={error} onRetry={reload} />}
      {!prices || !settings ? !error && <div className={styles.waiting} role="status" aria-label="Loading delivery prices">{Array.from({ length: 4 }, (_, index) => <span key={index} />)}<span /><span /></div> : <>
        {!canWrite && <Notice tone="info">You can view delivery prices. Changing them needs the delivery management permission.</Notice>}
        <PricingCards settings={settings} routes={prices.rates.length} {...part} />
        <div className={styles.columns}>
          <div><PricingMethod key={settings.version} prices={prices} {...part} /></div>
          <FeeCalculator key={settings.method} prices={prices} />
        </div>
        <FreeDeliveryRule key={`free-${settings.version}`} settings={settings} {...part} />
        <RoutesTable prices={prices} {...part} />
        <div className={styles.important}>
          <p><InfoIcon aria-hidden="true" /> <span><b>Important:</b> changes to delivery fees only apply to new orders. Orders already placed keep their delivery fee.</span></p>
          {settings.history.length > 0 && <details className={styles.changes}><summary>Last changed {date(settings.updatedAt!, true)}</summary>
            <ul>{settings.history.slice(0, 10).map((change) => <li key={change.at}>{date(change.at, true)}: {chargesWords(change, money)} <span>{change.by}</span></li>)}</ul></details>}
        </div>
      </>}
    </div>
  );
}
