/**
 * StandardFeeDialog: changes the standard fee, which applies wherever nothing more exact does. Module:
 * pages/admin/delivery/pricing; opened from the Standard Fee card and from the Fixed Fee and Zone-Based settings.
 * Props: settings, onClose, onSaved. State: the amount as typed.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon } from "lucide-react";
import Modal from "../../../../components/admin/Modal";
import { Notice } from "../../../../components/admin/States";
import type { DeliverySettings } from "../../../../frontApisRoute/deliveryRates";
import { amount } from "../../lib/deliveryPricing";
import { money } from "../../lib/format";
import MoneyField from "./MoneyField";
import { useSaveCharges } from "./useSaveCharges";
import ui from "../../../../components/admin/ui.module.css";

export default function StandardFeeDialog({ settings, onClose, onSaved }: { settings: DeliverySettings; onClose: () => void; onSaved: () => void }) {
  const [typed, setTyped] = useState(String(settings.deliveryFee));
  const { save, saving, error } = useSaveCharges(settings, onSaved);
  const deliveryFee = amount(typed, 1000);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (deliveryFee !== null && !saving && await save({ deliveryFee })) onClose();
  };
  return (
    <Modal open onClose={onClose} busy={saving} title="Standard fee" description="What delivery costs for each different product, however many of it the customer buys."
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="standard-fee" className={`${ui.button} ${ui.primary}`} disabled={saving || deliveryFee === null || deliveryFee === settings.deliveryFee}>{saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Save fee</button>
      </>}>
      <form id="standard-fee" onSubmit={submit}>
        <MoneyField label="Standard fee (GH₵)" value={typed} max={1000} disabled={saving} onChange={setTyped} hint={deliveryFee ? `3 different products cost ${money(deliveryFee * 3)} to deliver.` : undefined} />
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
