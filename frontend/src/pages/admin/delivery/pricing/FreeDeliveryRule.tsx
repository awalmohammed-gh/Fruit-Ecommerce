/**
 * FreeDeliveryRule: whether larger orders are delivered free, and from what amount. Module: pages/admin/delivery/pricing.
 * Props: settings, canWrite, onSaved. State: the switch and the amount as typed; nothing changes until they are saved.
 */
import { useState, type FormEvent } from "react";
import { GiftIcon, InfoIcon, LoaderCircleIcon } from "lucide-react";
import { Notice } from "../../../../components/admin/States";
import type { DeliverySettings } from "../../../../frontApisRoute/deliveryRates";
import { amount } from "../../lib/deliveryPricing";
import { money } from "../../lib/format";
import MoneyField from "./MoneyField";
import { useSaveCharges } from "./useSaveCharges";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./pricing.module.css";

export default function FreeDeliveryRule({ settings, canWrite, onSaved }: { settings: DeliverySettings; canWrite: boolean; onSaved: () => void }) {
  const [on, setOn] = useState(settings.freeDeliveryEnabled);
  const [typed, setTyped] = useState(String(settings.freeDeliveryOver));
  const { save, saving, error } = useSaveCharges(settings, onSaved);
  const over = amount(typed, 100_000);
  const changed = on !== settings.freeDeliveryEnabled || (over !== null && over !== settings.freeDeliveryOver);
  const submit = (event: FormEvent) => { event.preventDefault(); if (over !== null && changed && !saving) void save({ freeDeliveryEnabled: on, freeDeliveryOver: over }); };

  return (
    <section className={`${styles.panel} ${styles.freeRule}`} aria-labelledby="free-delivery">
      <span className={styles.panelIcon} aria-hidden="true"><GiftIcon /></span>
      <div><h2 id="free-delivery">Free Delivery Rule</h2><p>Deliver larger orders for free.</p></div>
      <form onSubmit={submit}>
        <label className={styles.freeSwitch}><input type="checkbox" role="switch" className={ui.switch} checked={on} disabled={!canWrite || saving} onChange={(event) => setOn(event.target.checked)} /> Enable free delivery</label>
        <MoneyField label="Order amount (GH₵)" value={typed} max={100_000} disabled={!canWrite || saving || !on} onChange={setTyped} />
        <p className={styles.tell}><InfoIcon aria-hidden="true" /> <span>{on && over !== null ? <>Customers get free delivery when their order is <b>above {money(over)}</b> (after discounts, before tax).</> : on ? "Enter the amount an order must pass." : "Every order pays for delivery, whatever its size."}</span></p>
        {canWrite && changed && <div className={styles.freeSave}>
          <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={saving} onClick={() => { setOn(settings.freeDeliveryEnabled); setTyped(String(settings.freeDeliveryOver)); }}>Undo</button>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={saving || over === null}>{saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Save rule</button></div>}
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}
