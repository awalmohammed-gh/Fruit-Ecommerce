/**
 * RouteDialog: a window to add a route, or to change one's price and whether GreenFarm delivers it, with its recent changes.
 * Module: pages/admin/delivery/pricing. Props: prices, rate (null to add one), onClose, onSaved. The form is RouteForm.
 */
import { useState } from "react";
import { LoaderCircleIcon } from "lucide-react";
import Modal from "../../../../components/admin/Modal";
import type { DeliveryPrices, DeliveryRate } from "../../../../frontApisRoute/deliveryRates";
import { date, money } from "../../lib/format";
import RouteForm from "./RouteForm";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./pricing.module.css";

export default function RouteDialog({ prices, rate, onClose, onSaved }: { prices: DeliveryPrices; rate: DeliveryRate | null; onClose: () => void; onSaved: () => void }) {
  const [active, setActive] = useState(rate?.active ?? true);
  return (
    <Modal open onClose={onClose} title={rate ? "Edit route" : "Add a route"} description="The fee is for each different product. The customer sees it at checkout, before ordering.">
      <RouteForm prices={prices} rate={rate} active={active} onSaved={() => { onSaved(); onClose(); }} footer={({ saving, ready }) => (
        <div className={styles.dialogButtons}>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!ready}>{saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} {rate ? "Save route" : "Add route"}</button>
        </div>)}>
        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>GreenFarm delivers this route</span><span className={ui.cellSecondary}>Off: nobody can order on this route, whatever the pricing method</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={active} onChange={(event) => setActive(event.target.checked)} />
        </label>
        {!!rate?.history.length && <details className={styles.changes}><summary>Recent changes</summary>
          <ul>{rate.history.slice(0, 8).map((change) => <li key={change.at}>{date(change.at, true)}: {change.removed ? "removed" : `${money(change.fee)}, ${change.active ? "delivered" : "not delivered"}`} <span>{change.by}</span></li>)}</ul></details>}
      </RouteForm>
    </Modal>
  );
}
