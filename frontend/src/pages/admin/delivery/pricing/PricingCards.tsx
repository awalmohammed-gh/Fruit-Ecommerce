/**
 * PricingCards: the four cards at the top: collecting the fee on or off, the standard fee, the number of routes, and free
 * delivery on or off. Module: pages/admin/delivery/pricing.
 * Props: settings, routes (how many there are), canWrite, onSaved. State: which change is being confirmed.
 * A switch changes what every customer pays straight away, so it asks first and says what will happen.
 */
import { useState, type ReactNode } from "react";
import { CoinsIcon, GiftIcon, InfoIcon, PencilIcon, RouteIcon, TruckIcon, type LucideIcon } from "lucide-react";
import { Notice } from "../../../../components/admin/States";
import { ConfirmDialog } from "../../../../components/admin/Modal";
import type { DeliverySettings } from "../../../../frontApisRoute/deliveryRates";
import { METHOD_LABEL } from "../../lib/deliveryPricing";
import { money, number } from "../../lib/format";
import StandardFeeDialog from "./StandardFeeDialog";
import { useSaveCharges } from "./useSaveCharges";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./pricing.module.css";

function Card({ tone, icon: Icon, name, about, value, quiet, note, children }: { tone: "green" | "amber" | "blue" | "gold"; icon: LucideIcon; name: string; about: string; value: string; quiet?: boolean; note: string; children?: ReactNode }) {
  return (
    <li className={styles.card} data-tone={tone} data-quiet={quiet || undefined}>
      <span className={styles.cardIcon} aria-hidden="true"><Icon /></span>
      <div className={styles.cardWords}>
        <h2>{name} <button type="button" className={styles.about} aria-label={`About ${name}: ${about}`} data-about={about}><InfoIcon aria-hidden="true" /></button></h2>
        <strong>{value}</strong>
        <small>{note}</small>
      </div>
      {children}
    </li>
  );
}

export default function PricingCards({ settings, routes, canWrite, onSaved }: { settings: DeliverySettings; routes: number; canWrite: boolean; onSaved: () => void }) {
  const [asking, setAsking] = useState<"collection" | "free" | "fee" | null>(null);
  const { save, saving, error } = useSaveCharges(settings, onSaved);
  const { feeEnabled, freeDeliveryEnabled } = settings;
  const free = money(settings.freeDeliveryOver);
  const close = () => { if (!saving) setAsking(null); };
  const confirm = async () => { if (await save(asking === "collection" ? { feeEnabled: !feeEnabled } : { freeDeliveryEnabled: !freeDeliveryEnabled })) setAsking(null); };
  const toggle = (name: string, on: boolean, what: "collection" | "free") =>
    <input type="checkbox" role="switch" className={ui.switch} aria-label={name} checked={on} disabled={!canWrite || saving} onChange={() => setAsking(what)} />;

  return (
    <>
      <ul className={styles.cards} aria-label="Delivery charges now">
        <Card tone="green" icon={TruckIcon} name="Delivery Collection" about="Off: delivery is free on every order, and all the prices here are kept for later." value={feeEnabled ? "On" : "Off"} quiet={!feeEnabled}
          note={feeEnabled ? "Customers are charged for delivery" : "Delivery is free for everyone"}>{toggle("Delivery collection", feeEnabled, "collection")}</Card>
        <Card tone="amber" icon={CoinsIcon} name="Standard Fee" about="For each different product in an order, however many of it the customer buys." value={money(settings.deliveryFee)}
          note={settings.method === "distance" ? "When a shop's place isn't known" : settings.method === "zone" ? "Where no route is saved" : "Everywhere in Ghana"}>
          {canWrite && <button type="button" className={ui.iconButton} aria-label="Change the standard fee" onClick={() => setAsking("fee")}><PencilIcon aria-hidden="true" /></button>}</Card>
        <Card tone="blue" icon={RouteIcon} name="Custom Routes" about="Areas and shops with their own delivery price, or that GreenFarm doesn't deliver to." value={number(routes)}
          note={settings.method === "zone" ? "Area and route prices" : `Prices not used by ${METHOD_LABEL[settings.method]}`} />
        <Card tone="gold" icon={GiftIcon} name="Free Delivery" about="Counted on the goods in stock in the basket. Pre-orders are counted on their own." value={freeDeliveryEnabled ? "On" : "Off"} quiet={!freeDeliveryEnabled}
          note={freeDeliveryEnabled ? `Orders above ${free}` : "Every order pays for delivery"}>{toggle("Free delivery on larger orders", freeDeliveryEnabled, "free")}</Card>
      </ul>
      {asking === "fee" && <StandardFeeDialog settings={settings} onClose={() => setAsking(null)} onSaved={onSaved} />}
      <ConfirmDialog open={asking === "collection" || asking === "free"} busy={saving} tone="primary" onClose={close} onConfirm={confirm}
        title={asking === "collection" ? feeEnabled ? "Stop charging for delivery?" : "Start charging for delivery?" : freeDeliveryEnabled ? "Turn free delivery off?" : "Turn free delivery on?"}
        confirmLabel={asking === "collection" ? feeEnabled ? "Stop charging" : "Start charging" : freeDeliveryEnabled ? "Turn off" : "Turn on"}
        message={<>{asking === "collection" ? feeEnabled ? "Delivery becomes free on every new order. Your prices are kept for when you turn it on again." : `New orders pay for delivery by the ${METHOD_LABEL[settings.method]} method from now on.`
          : freeDeliveryEnabled ? "New orders pay for delivery whatever their size." : `New orders above ${free} are delivered free.`} Orders already placed keep their fee.
          {error && <Notice tone="error">{error}</Notice>}</>} />
    </>
  );
}
