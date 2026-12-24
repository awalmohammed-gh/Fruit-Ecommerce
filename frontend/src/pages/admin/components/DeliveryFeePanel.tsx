/**
 * DeliveryFeePanel: what customers pay for delivery across Ghana: whether there is a fee at all, the standard fee, and
 * whether (and from what order size) delivery is free. Module: pages/admin/components; used by AdminDeliveryRates.
 *
 * Props: settings (from the server), canWrite (delivery:write; otherwise everything is read-only), onSaved.
 * State: the form, saving, error. API: PUT /api/admin/delivery/settings, which checks the permission, validates the
 * amounts and records who changed them. New quotes and orders use the change at once; placed orders keep their fee.
 * Turning the fee off makes delivery free on every order, whatever a route's own rate says; the amounts are kept for
 * when it is turned on again.
 * One checkout for several sellers (since 2026-12-22): when one rider collects from several sellers in one delivery,
 * the route's fee is charged once and the "charge for each extra seller" for every other seller (0: none).
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon, SaveIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Panel from "../../../components/admin/Panel";
import Badge from "../../../components/admin/Badge";
import { Notice } from "../../../components/admin/States";
import { deliveryRatesApi, type DeliveryCharges, type DeliverySettings } from "../../../frontApisRoute/deliveryRates";
import { date, money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

/** One state of the charges in a sentence, for the summary and the history. */
const describe = (charges: DeliveryCharges) => !charges.feeEnabled ? "Delivery fee off (free on every order)"
  : `${money(charges.deliveryFee)} fee, ${charges.freeDeliveryEnabled ? `free over ${money(charges.freeDeliveryOver)}` : "no free-delivery level"}${charges.extraPickupFee ? `, ${money(charges.extraPickupFee)} for each extra seller` : ""}`;
/** An amount as typed, or null when it isn't cedis with at most two decimals. */
const amount = (text: string, max: number) => {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) && value >= 0 && value <= max && Math.round(value * 100) / 100 === value ? value : null;
};

export default function DeliveryFeePanel({ settings, canWrite, onSaved }: { settings: DeliverySettings; canWrite: boolean; onSaved: () => void }) {
  const [feeEnabled, setFeeEnabled] = useState(settings.feeEnabled);
  const [fee, setFee] = useState(String(settings.deliveryFee));
  const [freeDeliveryEnabled, setFreeDeliveryEnabled] = useState(settings.freeDeliveryEnabled);
  const [over, setOver] = useState(String(settings.freeDeliveryOver));
  const [extra, setExtra] = useState(String(settings.extraPickupFee ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const deliveryFee = amount(fee, 1000), freeDeliveryOver = amount(over, 100_000), extraPickupFee = amount(extra, 1000);
  const changed = feeEnabled !== settings.feeEnabled || freeDeliveryEnabled !== settings.freeDeliveryEnabled || deliveryFee !== settings.deliveryFee || freeDeliveryOver !== settings.freeDeliveryOver
    || extraPickupFee !== (settings.extraPickupFee ?? 0);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !changed || deliveryFee === null || freeDeliveryOver === null || extraPickupFee === null) return;
    setSaving(true);
    setError("");
    try {
      const { message } = await deliveryRatesApi.saveSettings({ feeEnabled, deliveryFee, freeDeliveryEnabled, freeDeliveryOver, extraPickupFee, version: settings.version });
      toast.success(message);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save the delivery fee"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel id="delivery-fee" title="Delivery fee" description="What customers pay for delivery, anywhere in Ghana. A route with its own rate below uses that rate instead of the standard fee."
      actions={<Badge tone={settings.feeEnabled ? "success" : "neutral"}>{settings.feeEnabled ? "Fee on" : "Fee off: delivery is free"}</Badge>}>
      <form onSubmit={save} className={styles.stack16}>
        <fieldset disabled={!canWrite || saving} className={styles.stack16} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>Charge for delivery</span><span className={ui.cellSecondary}>Off: delivery is free on every order in Ghana, whatever the route</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={feeEnabled} onChange={(event) => setFeeEnabled(event.target.checked)} />
          </label>
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>Free delivery on larger orders</span><span className={ui.cellSecondary}>On: an order above the amount below is delivered free</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={freeDeliveryEnabled} disabled={!feeEnabled} onChange={(event) => setFreeDeliveryEnabled(event.target.checked)} />
          </label>
          <div className={ui.formGrid}>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="standard-delivery-fee">Standard delivery fee</label>
              <div className={ui.affix}><span className={ui.affixText}>GHS</span>
                <input id="standard-delivery-fee" className={`${ui.input} ${ui.num}`} type="number" min={0} max={1000} step="0.01" inputMode="decimal" value={fee} disabled={!feeEnabled} onChange={(event) => setFee(event.target.value)} aria-invalid={deliveryFee === null || undefined} aria-describedby="standard-delivery-fee-hint" />
              </div>
              <span id="standard-delivery-fee-hint" className={ui.hint}>From 0 to 1,000 cedis, with up to two decimals.</span>
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="delivery-over">Free delivery over</label>
              <div className={ui.affix}><span className={ui.affixText}>GHS</span>
                <input id="delivery-over" className={`${ui.input} ${ui.num}`} type="number" min={0} max={100000} step="0.01" inputMode="decimal" value={over} disabled={!feeEnabled || !freeDeliveryEnabled} onChange={(event) => setOver(event.target.value)} aria-invalid={freeDeliveryOver === null || undefined} aria-describedby="delivery-over-hint" />
              </div>
              <span id="delivery-over-hint" className={ui.hint}>Counted on everything in stock the customer checks out at once (on each seller's order for a single seller's checkout), before delivery and tax.</span>
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="extra-pickup-fee">Charge for each extra seller</label>
              <div className={ui.affix}><span className={ui.affixText}>GHS</span>
                <input id="extra-pickup-fee" className={`${ui.input} ${ui.num}`} type="number" min={0} max={1000} step="0.01" inputMode="decimal" value={extra} disabled={!feeEnabled} onChange={(event) => setExtra(event.target.value)} aria-invalid={extraPickupFee === null || undefined} aria-describedby="extra-pickup-fee-hint" />
              </div>
              <span id="extra-pickup-fee-hint" className={ui.hint}>When one rider collects from several sellers for one customer, the route fee is charged once, and this amount for every other seller. 0: no extra charge.</span>
            </div>
          </div>
        </fieldset>
        {error && <Notice tone="error">{error}</Notice>}
        {canWrite && <div className={styles.inlineStatus}>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!changed || saving || deliveryFee === null || freeDeliveryOver === null || extraPickupFee === null}>
            {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />} {saving ? "Saving…" : "Save delivery fee"}
          </button>
          <span className={ui.hint}>Applies to new orders straight away. Orders already placed keep their fee.</span>
        </div>}
        {settings.history.length > 0 && <details>
          <summary className={ui.hint} style={{ cursor: "pointer" }}>Last changed {date(settings.updatedAt!, true)} by {settings.updatedBy}</summary>
          <ul className={ui.cellStack} style={{ marginTop: 8 }}>{settings.history.slice(0, 10).map((change) => <li key={change.at} className={ui.cellSecondary}>{date(change.at, true)}: {describe(change)} ({change.by})</li>)}</ul>
        </details>}
      </form>
    </Panel>
  );
}
