/**
 * AdminSellingUnits (/admin/selling-units): the measures sellers choose from when they add a product's sizes (kilogram,
 * bag, olonka, crate...). Module: pages/admin. A shelf for each kind, with a tile per unit: its short form (or the
 * picture of its kind), its name and how many products use it. catalogue/UnitModal.tsx adds and edits.
 * A unit is switched off instead of deleted: products already using it keep it, and it is no longer offered for new
 * options. Its code never changes, since products and orders store it.
 * API: sellingUnitsApi.manage (needs categories:manage, which the server checks).
 */
import { useState } from "react";
import { BoxesIcon, HandIcon, MilkIcon, PackageIcon, PlusIcon, ScaleIcon, ShoppingBasketIcon, type LucideIcon } from "lucide-react";
import { SearchInput } from "../../components/admin/Filters";
import { unitCategoryLabels } from "../../components/admin/unitCategories";
import { sellingUnitsApi, type ManagedUnit, type UnitCategory } from "../../frontApisRoute/sellingUnits";
import { useResource } from "../../hooks/useResource";
import { invalidateSellingUnits } from "../../hooks/useSellingUnits";
import { measuredUnits } from "../../utils/sellingOptions";
import CatalogueHeader from "./catalogue/CatalogueHeader";
import ListStates from "./catalogue/ListStates";
import UnitModal from "./catalogue/UnitModal";
import { number, plural } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./catalogue/taxonomy.module.css";

const KINDS: Record<UnitCategory, { icon: LucideIcon; text: string }> = {
  weight: { icon: ScaleIcon, text: "Read from a scale" },
  volume: { icon: MilkIcon, text: "Poured and measured" },
  individual: { icon: HandIcon, text: "Counted one by one" },
  packaging: { icon: PackageIcon, text: "The seller says what fits inside" },
  market: { icon: ShoppingBasketIcon, text: "As on the market; the seller says how much it holds" },
  grouped: { icon: BoxesIcon, text: "Several tied or packed together" },
};

export default function AdminSellingUnits() {
  const list = useResource("admin-selling-units", sellingUnitsApi.manage);
  const [editing, setEditing] = useState<{ unit: ManagedUnit | null; kind?: UnitCategory } | null>(null);
  const [search, setSearch] = useState("");
  const units = list.data?.units ?? null, term = search.trim().toLowerCase();
  const found = units && units.filter((unit) => !term || `${unit.name} ${unit.abbreviation} ${unitCategoryLabels[unit.category]}`.toLowerCase().includes(term));
  const kinds = (Object.keys(unitCategoryLabels) as UnitCategory[]).map((kind) => ({ kind, units: found?.filter((unit) => unit.category === kind) ?? [] })).filter((shelf) => !term || shelf.units.length > 0);

  return (
    <>
      <CatalogueHeader icon={ScaleIcon} title="Selling Units" count={units ? `${number(units.filter((unit) => unit.isActive).length)} offered` : undefined}
        text="The measures sellers can choose, such as a kilogram, an olonka or a crate.">
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing({ unit: null })}><PlusIcon aria-hidden="true" /> Add unit</button>
      </CatalogueHeader>
      <div className={styles.unitSearch}><SearchInput label="Search units" placeholder="Search units" value={search} onChange={setSearch} /></div>
      <ListStates rows={found} error={list.error} onRetry={list.reload} shape="card" empty={{ icon: ScaleIcon, title: "No units match", text: "Try another word." }}>
        <div className={styles.kinds}>
          {kinds.map(({ kind, units: shelf }) => {
            const { icon: Icon, text } = KINDS[kind];
            return (
              <section key={kind} className={styles.kind} aria-label={unitCategoryLabels[kind]}>
                <header>
                  <span aria-hidden="true"><Icon /></span>
                  <h2>{unitCategoryLabels[kind]}<small>{text}</small></h2>
                  <button type="button" className={styles.add} onClick={() => setEditing({ unit: null, kind })}><PlusIcon aria-hidden="true" /> Add<span className="sr-only"> a unit to {unitCategoryLabels[kind]}</span></button>
                </header>
                <ul>
                  {shelf.map((unit) => (
                    <li key={unit.code}>
                      <button type="button" data-off={!unit.isActive || undefined} onClick={() => setEditing({ unit })} aria-label={`Edit ${unit.name}, ${unit.productCount ? `used by ${plural(unit.productCount, "product")}` : "not used yet"}${unit.isActive ? "" : ", switched off"}`}>
                        <i aria-hidden="true">{unit.abbreviation || <Icon />}</i>
                        <span><b>{unit.name}</b><small>{measuredUnits[unit.code] ? "Exact" : "Size varies"}</small></span>
                        <em data-used={unit.productCount > 0 || undefined}>{!unit.isActive ? "Off" : unit.productCount ? number(unit.productCount) : "–"}</em>
                      </button>
                    </li>
                  ))}
                  {!shelf.length && <li className={styles.none}>No units of this kind yet.</li>}
                </ul>
              </section>
            );
          })}
        </div>
        <p className={styles.key}>The number on the right is how many products use the unit. "Size varies" means the seller says how much one holds. Press a unit to change it or switch it off.</p>
      </ListStates>
      {editing && <UnitModal unit={editing.unit} {...(editing.kind && { kind: editing.kind })} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); invalidateSellingUnits(); list.reload(); }} />}
    </>
  );
}
