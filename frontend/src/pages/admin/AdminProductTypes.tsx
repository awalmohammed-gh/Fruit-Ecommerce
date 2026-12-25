/**
 * AdminProductTypes (/admin/product-types): what products can be (Rice, Eggs, Liquid milk...), and the units and sizes that
 * suit each. Module: pages/admin. Categories stand on the left in the shop's order; the open one shows its subcategories
 * as shelves with a tile for each type. A search looks through every category at once.
 * Nothing is deleted: a type that is switched off stays on products that have it. "Something else" can't be changed, so
 * every product can always be listed.
 * State: the type being added or edited, whether the subcategories are open, and the search; the open category is in the
 * address. API: productTypesApi.manage (needs categories:manage). Forms: catalogue/TypeModal.tsx and SubcategoriesModal.tsx.
 */
import { useState } from "react";
import { LayersIcon, PencilIcon, PlusIcon, TagsIcon } from "lucide-react";
import { SearchInput } from "../../components/admin/Filters";
import { Notice } from "../../components/admin/States";
import { productTypesApi, type ManagedType } from "../../frontApisRoute/productTypes";
import { invalidateProductTypes } from "../../hooks/useProductTypes";
import { useResource } from "../../hooks/useResource";
import { useSellingUnits } from "../../hooks/useSellingUnits";
import { inHomeOrder } from "../../utils/categoryPhotos";
import { orList, sizeKindNames } from "../../utils/productTypes";
import CatalogueHeader from "./catalogue/CatalogueHeader";
import ListStates from "./catalogue/ListStates";
import SubcategoriesModal from "./catalogue/SubcategoriesModal";
import TypeModal from "./catalogue/TypeModal";
import { useListParams } from "./catalogue/useListParams";
import { number, plural } from "./lib/format";
import { useCategories } from "./lib/useCategories";
import ui from "../../components/admin/ui.module.css";
import styles from "./catalogue/taxonomy.module.css";

/** Every subcategory's "Something else". It accepts anything, and the server doesn't let it change. */
const isOther = (type: ManagedType) => type.code === `${type.subcategory}-other`;

export default function AdminProductTypes() {
  const list = useResource("admin-product-types", productTypesApi.manage);
  const categories = useCategories();
  const { units } = useSellingUnits();
  const { get, set } = useListParams();
  const [editing, setEditing] = useState<{ type: ManagedType | null; subcategory?: string } | null>(null);
  const [managing, setManaging] = useState(false);
  const [search, setSearch] = useState("");
  const { data } = list, subcategories = data?.subcategories ?? [], term = search.trim().toLowerCase();
  const aisles = inHomeOrder([...new Set(subcategories.map((entry) => entry.category))].map((slug) => ({ slug })));
  const open = aisles.some(({ slug }) => slug === get("category")) ? get("category") : aisles[0]?.slug ?? "";
  const typesIn = (code: string) => data?.types.filter((type) => type.subcategory === code) ?? [];
  const ownTypes = (slug: string) => subcategories.filter((entry) => entry.category === slug).flatMap((entry) => typesIn(entry.code)).filter((type) => !isOther(type));
  const matches = (type: ManagedType, shelf: string) => `${type.name} ${shelf} ${type.words.join(" ")}`.toLowerCase().includes(term);
  // The open category's shelves, empty ones too; while searching, every shelf that holds a match.
  const shelves = data && (term
    ? aisles.flatMap(({ slug }) => subcategories.filter((entry) => entry.category === slug)).map((entry) => ({ entry, types: typesIn(entry.code).filter((type) => matches(type, entry.name)) })).filter(({ types }) => types.length > 0)
    : subcategories.filter((entry) => entry.category === open).map((entry) => ({ entry, types: typesIn(entry.code) })));
  const nameOf = (code: string) => units?.find((unit) => unit.code === code)?.name ?? code;
  const saved = () => { setEditing(null); invalidateProductTypes(); list.reload(); };

  return (
    <>
      <CatalogueHeader icon={TagsIcon} title="Product Types" count={data ? `${number(data.types.filter((type) => type.isActive && !isOther(type)).length)} offered` : undefined}
        text="What a product is decides which units and sizes its seller is offered: eggs by the piece or tray, milk by the bottle.">
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setManaging(true)} disabled={!data}><LayersIcon aria-hidden="true" /> Subcategories</button>
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing({ type: null })} disabled={!data || !units}><PlusIcon aria-hidden="true" /> Add product type</button>
      </CatalogueHeader>
      {!!data?.withoutType && <Notice tone="info">{plural(data.withoutType, "product")} from before product types existed {data.withoutType === 1 ? "has none yet. It sells as usual, and its form suggests one." : "have none yet. They sell as usual, and their form suggests one."}</Notice>}

      <div className={styles.browser}>
        <div className={styles.rail}>
          <SearchInput label="Search product types" placeholder="Search every category" value={search} onChange={setSearch} />
          <div className={styles.railList} role="group" aria-label="Categories">
            {aisles.map(({ slug }) => <button key={slug} type="button" aria-pressed={!term && slug === open} onClick={() => { setSearch(""); set("category", slug); }}><span>{categories.nameOf(slug)}</span><strong>{number(ownTypes(slug).length)}</strong></button>)}
          </div>
        </div>
        <div className={styles.shelves} aria-live="polite">
          <ListStates rows={shelves} error={list.error} onRetry={list.reload} shape="card" empty={{ icon: TagsIcon, title: "No product types match", text: "Try another word." }}>
            {shelves?.map(({ entry, types }) => (
              <section key={entry.code} className={styles.shelf} aria-label={entry.name}>
                <header>
                  <h2>{entry.name}{term && <small>{categories.nameOf(entry.category)}</small>}{!entry.isActive && <em>Switched off</em>}</h2>
                  <button type="button" className={styles.add} disabled={!units} onClick={() => setEditing({ type: null, subcategory: entry.code })}><PlusIcon aria-hidden="true" /> Add<span className="sr-only"> a type to {entry.name}</span></button>
                </header>
                <ul>
                  {types.map((type) => {
                    const offered = type.isActive && entry.isActive, used = type.productCount ? plural(type.productCount, "product") : "Not used yet";
                    return isOther(type) ? <li key={type.code} className={styles.other}><b>{type.name}</b><span>Takes anything that has no type of its own. Always there. {used}.</span></li> : (
                      <li key={type.code} className={styles.type} data-off={!offered || undefined}>
                        <button type="button" disabled={!units} onClick={() => setEditing({ type })} aria-label={`Edit ${type.name}`}><b>{type.name}</b><PencilIcon aria-hidden="true" /></button>
                        <span>Sold by {orList(type.sizes.map((kind) => sizeKindNames[kind]))}</span>
                        {type.units.length > 0 && <span className={styles.chips}>{type.units.slice(0, 4).map((code) => <i key={code}>{nameOf(code)}</i>)}{type.units.length > 4 && <i>+{type.units.length - 4}</i>}</span>}
                        <small>{used}{!offered && <em>Switched off</em>}</small>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </ListStates>
        </div>
      </div>
      {editing && units && <TypeModal type={editing.type} subcategory={editing.subcategory ?? ""} subcategories={subcategories} units={units} onClose={() => setEditing(null)} onSaved={saved} />}
      {managing && <SubcategoriesModal subcategories={subcategories} categories={categories.data?.categories ?? []} onClose={() => setManaging(false)} onSaved={saved} />}
    </>
  );
}
