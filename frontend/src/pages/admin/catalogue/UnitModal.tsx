/**
 * UnitModal: adds a selling unit or edits one. Module: pages/admin/catalogue; used by AdminSellingUnits.
 * Props: unit (null for a new one), kind (chosen for a new one), onClose, onSaved. API: sellingUnitsApi.create and update.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import { Notice } from "../../../components/admin/States";
import { unitCategoryLabels } from "../../../components/admin/unitCategories";
import { sellingUnitsApi, type ManagedUnit, type UnitCategory } from "../../../frontApisRoute/sellingUnits";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

/** Adds a unit, or edits one: its name, abbreviation, kind, place in the list and whether it is offered. State: the form, saving and the error. */
export default function UnitModal({ unit, kind = "packaging", onClose, onSaved }: { unit: ManagedUnit | null; kind?: UnitCategory; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(unit?.name ?? "");
  const [abbreviation, setAbbreviation] = useState(unit?.abbreviation ?? "");
  const [category, setCategory] = useState<UnitCategory>(unit?.category ?? kind);
  const [sortOrder, setSortOrder] = useState(unit ? String(unit.sortOrder) : "");
  const [isActive, setIsActive] = useState(unit?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const order = Number(sortOrder);
  const validOrder = sortOrder.trim() === "" ? !unit : Number.isInteger(order) && order >= 0 && order <= 100_000;
  const valid = !!name.trim() && validOrder;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError("");
    const fields = { name: name.trim(), abbreviation: abbreviation.trim(), category, isActive, ...(sortOrder.trim() && { sortOrder: order }) };
    try {
      const result = unit ? await sellingUnitsApi.update(unit.code, fields) : await sellingUnitsApi.create(fields);
      toast.success(`${result.message}: ${fields.name}`);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this unit"));
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} busy={saving} title={unit ? "Edit selling unit" : "Add selling unit"} description="Sellers see the name when they add a selling option."
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="unit-form" className={`${ui.button} ${ui.primary}`} disabled={!valid || saving}>
          {saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} {unit ? "Save changes" : "Add unit"}
        </button>
      </>}>
      <form id="unit-form" onSubmit={save} className={styles.stack16}>
        <div className={ui.formGrid}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="unit-name">Name</label>
            <input id="unit-name" className={ui.input} maxLength={40} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Crate" autoFocus />
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="unit-short">Abbreviation <span className={ui.optional}>(optional)</span></label>
            <input id="unit-short" className={ui.input} maxLength={10} value={abbreviation} onChange={(event) => setAbbreviation(event.target.value)} placeholder="e.g. ctn" />
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="unit-kind">Kind</label>
            <select id="unit-kind" className={ui.select} value={category} onChange={(event) => setCategory(event.target.value as UnitCategory)}>
              {(Object.keys(unitCategoryLabels) as UnitCategory[]).map((key) => <option key={key} value={key}>{unitCategoryLabels[key]}</option>)}
            </select>
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="unit-order">Place in the list {!unit && <span className={ui.optional}>(optional)</span>}</label>
            <input id="unit-order" className={`${ui.input} ${ui.num}`} type="number" min={0} max={100000} step={1} inputMode="numeric" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} aria-describedby="unit-order-hint" />
            <span id="unit-order-hint" className={ui.hint}>Lower numbers come first.{!unit && " Left blank, it goes last."}</span>
          </div>
        </div>
        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>Offer this unit to sellers</span><span className={ui.cellSecondary}>Off: it can't be chosen for new options. Products that already use it are unchanged.</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
