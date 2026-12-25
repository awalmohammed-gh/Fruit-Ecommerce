/**
 * Delivery Pricing Management (/admin/delivery/rates): how a delivery fee is worked out, the routes with their own price,
 * a calculator, and free delivery. Module: admin, delivery management.
 *
 * This file loads the prices and puts the parts of the page together; each part is in pages/admin/delivery/pricing:
 * PricingCards (the four numbers and switches), PricingMethod (fixed, by zone or by distance), FeeCalculator,
 * FreeDeliveryRule and RoutesTable. Words and small rules: lib/deliveryPricing.ts.
 *
 * Hooks: useResource (the prices; loaded again after every save), useAdminAuth (who may change what; the server checks
 * it again): routes need delivery:write, everything else on the page is the Super Admin's alone. API: frontApisRoute/deliveryRates.ts.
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
  const canRoute = adminCan(admin, "delivery:write"), isOwner = admin?.platformRole === "super-admin";
  const { data: prices, error, reload } = useResource("admin-delivery-rates", deliveryRatesApi.list);
  const settings = prices?.settings;

  return (
    <div className={styles.page}>
      <DeliveryHero icon={TruckIcon} title="Delivery Pricing Management" text="Set how delivery fees are worked out, manage routes and coverage, and control free delivery." />
      {error && <ErrorState message={error} onRetry={reload} />}
      {!prices || !settings ? !error && <div className={styles.waiting} role="status" aria-label="Loading delivery prices">{Array.from({ length: 4 }, (_, index) => <span key={index} />)}<span /><span /></div> : <>
        {!isOwner && <Notice tone="info">{canRoute ? "You can add and change the price of a route. Only the Super Admin can change the standard fee, the pricing method and free delivery." : "You can look at the delivery prices, but not change them."}</Notice>}
        <PricingCards settings={settings} routes={prices.rates.length} canWrite={isOwner} onSaved={reload} />
        <div className={styles.columns}>
          <div><PricingMethod key={settings.version} prices={prices} canWrite={isOwner} canRoute={canRoute} onSaved={reload} /></div>
          <FeeCalculator key={settings.method} prices={prices} />
        </div>
        <FreeDeliveryRule key={`free-${settings.version}`} settings={settings} canWrite={isOwner} onSaved={reload} />
        <RoutesTable prices={prices} canWrite={canRoute} onSaved={reload} />
        <div className={styles.important}>
          <p><InfoIcon aria-hidden="true" /> <span><b>Important:</b> changes to delivery fees only apply to new orders. Orders already placed keep their delivery fee.</span></p>
          {settings.history.length > 0 && <details className={styles.changes}><summary>Last changed {date(settings.updatedAt!, true)}</summary>
            <ul>{settings.history.slice(0, 10).map((change) => <li key={change.at}>{date(change.at, true)}: {chargesWords(change, money)} <span>{change.by}</span></li>)}</ul></details>}
        </div>
      </>}
    </div>
  );
}
