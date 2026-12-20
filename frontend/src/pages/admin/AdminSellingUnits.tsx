/**
 * AdminSellingUnits (/admin/selling-units): the units sellers choose from when they add a product's selling options
 * (kilogram, bag, olonka, crate...). Feature: platform administration, catalogue. Module: pages/admin.
 * A table of units with their kind, how many products use each and whether it is offered; UnitModal adds or edits one.
 * A unit is switched off instead of deleted: products already using it keep it, and it is no longer offered for new
 * options. Its code never changes, since products and orders store it.
 * Props: none. State: the unit being added or edited, the search. API: sellingUnitsApi.manage, create and update
 * (the server checks the categories permission, validates every field and records who changed what).
 * Loading, error and empty states come from DataTable.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon, PencilIcon, PlusIcon, ScaleIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Modal from "../../components/admin/Modal";
import Badge from "../../components/admin/Badge";
import { Notice } from "../../components/admin/States";
import { SearchInput, Toolbar } from "../../components/admin/Filters";
import { unitCategoryLabels } from "../../components/admin/unitCategories";
import { sellingUnitsApi, type ManagedUnit, type UnitCategory } from "../../frontApisRoute/sellingUnits";
import { invalidateSellingUnits } from "../../hooks/useSellingUnits";
import { useResource } from "../../hooks/useResource";
import { measuredUnits } from "../../utils/sellingOptions";
import { number, plural } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";

export default function AdminSellingUnits() {
  const list = useResource("admin-selling-units", sellingUnitsApi.manage);
  const [editing, setEditing] = useState<{ unit: ManagedUnit | null } | null>(null);
  const [search, setSearch] = useState("");
  const units = list.data?.units ?? null;
  const term = search.trim().toLowerCase();
  const rows = units && units.filter((unit) => !term || `${unit.name} ${unit.abbreviation} ${unitCategoryLabels[unit.category]}`.toLowerCase().includes(term));

  const columns: Column<ManagedUnit>[] = [
    { key: "name", header: "Unit", primary: true, render: (unit) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{unit.name}</span>{unit.abbreviation && <span className={ui.cellSecondary}>{unit.abbreviation}</span>}</div> },
    { key: "category", header: "Kind", render: (unit) => unitCategoryLabels[unit.category] },
    { key: "size", header: "Size", render: (unit) => <span className={ui.cellSecondary}>{measuredUnits[unit.code] ? "Is a measurement" : "Set by the seller"}</span> },
    { key: "products", header: "Used by", align: "right", render: (unit) => unit.productCount ? plural(unit.productCount, "product") : <span className={ui.cellSecondary}>None</span> },
    { key: "status", header: "Status", render: (unit) => <Badge tone={unit.isActive ? "success" : "neutral"}>{unit.isActive ? "Offered" : "Switched off"}</Badge> },
    { key: "actions", header: "", align: "right", render: (unit) => <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setEditing({ unit })} aria-label={`Edit ${unit.name}`}><PencilIcon aria-hidden="true" /> Edit</button> },
  ];

  return (
    <>
      <PageHeader title="Selling units" description="The units sellers can choose for a product's selling options, such as a bag, an olonka or a crate. The seller states the size of a bag or basket, because it varies."
        count={units ? `${number(units.filter((unit) => unit.isActive).length)} offered` : undefined}
        actions={<button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing({ unit: null })}><PlusIcon aria-hidden="true" /> Add unit</button>} />
      <Panel flush>
        <Toolbar><SearchInput label="Search units" placeholder="Search units" value={search} onChange={setSearch} /></Toolbar>
        <DataTable label="Selling units" columns={columns} rows={rows} rowKey={(unit) => unit.code} loading={list.loading} error={list.error} onRetry={list.reload}
          empty={{ icon: ScaleIcon, title: "No units match", text: "Try another name." }} />
      </Panel>
      {editing && <UnitModal unit={editing.unit} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); invalidateSellingUnits(); list.reload(); }} />}
    </>
  );
}

/** Adds a unit, or edits one: its name, abbreviation, kind, place in the list and whether it is offered. State: the form, saving and the error. */
function UnitModal({ unit, onClose, onSaved }: { unit: ManagedUnit | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(unit?.name ?? "");
  const [abbreviation, setAbbreviation] = useState(unit?.abbreviation ?? "");
  const [category, setCategory] = useState<UnitCategory>(unit?.category ?? "packaging");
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
