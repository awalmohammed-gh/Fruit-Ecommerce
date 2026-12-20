/**
 * AdminProductTypes (/admin/product-types): what products can be (Rice, Eggs, Liquid milk...), in their subcategories,
 * and for each the units and sizes that suit it. Feature: platform administration, catalogue. Module: pages/admin.
 * A table of types with a search and a category filter. TypeModal adds or edits one; SubcategoriesModal adds, renames or
 * switches off subcategories.
 * Rules: the recommended units come first in sellers' forms, but any other may be used; the kinds of size are enforced by
 * the server. Nothing is deleted: a type that is switched off stays on products that have it. "Something else" can't be
 * changed, so every product can always be listed.
 * Props: none. State: the type being added or edited, whether the subcategories are open, the search and the filter.
 * API: productTypesApi.manage, create, update, createSubcategory and updateSubcategory (the server checks the categories
 * permission, validates every field and records who changed what). Loading, error and empty states come from DataTable.
 */
import { useId, useState, type FormEvent } from "react";
import { LoaderCircleIcon, PencilIcon, PlusIcon, TagsIcon, Trash2Icon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Modal from "../../components/admin/Modal";
import Badge from "../../components/admin/Badge";
import PackageFields from "../../components/admin/PackageFields";
import { fieldsFor } from "../../components/admin/optionField";
import { Notice } from "../../components/admin/States";
import { SearchInput, Select, Toolbar } from "../../components/admin/Filters";
import { productTypesApi, type ManagedSubcategory, type ManagedType } from "../../frontApisRoute/productTypes";
import { invalidateProductTypes } from "../../hooks/useProductTypes";
import { useSellingUnits } from "../../hooks/useSellingUnits";
import { useResource } from "../../hooks/useResource";
import { blankOption, presetFields, presetOf, shownLabel, type OptionDraft, type SellingUnit } from "../../utils/optionForm";
import { misfit, orList, sizeKindNames, type ProductType } from "../../utils/productTypes";
import type { SizeKind } from "../../utils/sellingOptions";
import { useCategories } from "./lib/useCategories";
import { number, plural } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";
import own from "./AdminProductTypes.module.css";

/** Every subcategory's "Something else". It accepts anything, and the server doesn't let it change. */
const isOther = (type: ManagedType) => type.code === `${type.subcategory}-other`;
const MAX_PRESETS = 10;

export default function AdminProductTypes() {
  const list = useResource("admin-product-types", productTypesApi.manage);
  const categories = useCategories();
  const { units } = useSellingUnits();
  const [editing, setEditing] = useState<{ type: ManagedType | null } | null>(null);
  const [managing, setManaging] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const subcategories = list.data?.subcategories ?? [];
  const places = new Map(subcategories.map((entry) => [entry.code, entry]));
  const term = search.trim().toLowerCase();
  // Grouped as in the sellers' form: by category, then subcategory, each in the server's order.
  const groups = [...new Set(subcategories.map((entry) => entry.category))].flatMap((slug) => subcategories.filter((entry) => entry.category === slug).map((entry) => entry.code));
  const rows = list.data && [...list.data.types].sort((a, b) => groups.indexOf(a.subcategory) - groups.indexOf(b.subcategory)).filter((type) => (!category || places.get(type.subcategory)?.category === category)
    && (!term || `${type.name} ${places.get(type.subcategory)?.name ?? ""} ${type.words.join(" ")}`.toLowerCase().includes(term)));
  const nameOf = (code: string) => units?.find((unit) => unit.code === code)?.name ?? code;
  const saved = () => { setEditing(null); invalidateProductTypes(); list.reload(); };

  const columns: Column<ManagedType>[] = [
    { key: "name", header: "Product type", primary: true, render: (type) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{type.name}</span><span className={ui.cellSecondary}>{places.get(type.subcategory)?.name ?? type.subcategory}</span></div> },
    { key: "category", header: "Category", render: (type) => <span className={ui.cellSecondary}>{categories.nameOf(places.get(type.subcategory)?.category ?? "")}</span> },
    { key: "units", header: "Recommended units", render: (type) => <span className={ui.cellSecondary}>{type.units.length ? type.units.map(nameOf).join(", ") : "None"}</span> },
    { key: "sizes", header: "Sold by", render: (type) => <span className={ui.cellSecondary}>{type.sizes.map((kind) => sizeKindNames[kind]).join(", ")}</span> },
    { key: "products", header: "Used by", align: "right", render: (type) => type.productCount ? plural(type.productCount, "product") : <span className={ui.cellSecondary}>None</span> },
    { key: "status", header: "Status", render: (type) => { const offered = type.isActive && places.get(type.subcategory)?.isActive !== false; return <Badge tone={offered ? "success" : "neutral"}>{offered ? "Offered" : "Switched off"}</Badge>; } },
    { key: "actions", header: "", align: "right", render: (type) => isOther(type) ? <span className={ui.cellSecondary}>Always there</span>
      : <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={!units} onClick={() => setEditing({ type })} aria-label={`Edit ${type.name}`}><PencilIcon aria-hidden="true" /> Edit</button> },
  ];

  return (
    <>
      <PageHeader title="Product types" description="What a product is decides which selling units and sizes its seller is offered: eggs by the piece or tray, milk by the bottle."
        count={list.data ? `${number(list.data.types.filter((type) => type.isActive && !isOther(type)).length)} offered` : undefined}
        actions={<>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setManaging(true)} disabled={!list.data}>Subcategories</button>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing({ type: null })} disabled={!list.data || !units}><PlusIcon aria-hidden="true" /> Add product type</button>
        </>} />
      {!!list.data?.withoutType && <div className={own.notice}><Notice tone="info">{plural(list.data.withoutType, "product")} from before product types existed {list.data.withoutType === 1 ? "has none yet. It sells as usual, and its form suggests one." : "have none yet. They sell as usual, and their form suggests one."}</Notice></div>}
      <Panel flush>
        <Toolbar>
          <SearchInput label="Search product types" placeholder="Search product types" value={search} onChange={setSearch} />
          <Select label="Category" value={category} onChange={setCategory} options={[{ value: "", label: "All categories" }, ...[...new Set(subcategories.map((entry) => entry.category))].map((slug) => ({ value: slug, label: categories.nameOf(slug) }))]} />
        </Toolbar>
        <DataTable label="Product types" columns={columns} rows={rows} rowKey={(type) => type.code} loading={list.loading} error={list.error} onRetry={list.reload}
          empty={{ icon: TagsIcon, title: "No product types match", text: "Try another name or category." }} />
      </Panel>
      {editing && units && <TypeModal type={editing.type} subcategories={subcategories} units={units} onClose={() => setEditing(null)} onSaved={saved} />}
      {managing && <SubcategoriesModal subcategories={subcategories} categories={categories.data?.categories ?? []} onClose={() => setManaging(false)} onSaved={saved} />}
    </>
  );
}

interface TypeModalProps { type: ManagedType | null; subcategories: ManagedSubcategory[]; units: SellingUnit[]; onClose: () => void; onSaved: () => void }

/** Adds a type or edits one. State: the form (words as typed, examples as option drafts), saving and the error. */
function TypeModal({ type, subcategories, units, onClose, onSaved }: TypeModalProps) {
  const [name, setName] = useState(type?.name ?? "");
  const [subcategory, setSubcategory] = useState(type?.subcategory ?? "");
  const [chosen, setChosen] = useState<string[]>(type?.units ?? []);
  const [sizes, setSizes] = useState<SizeKind[]>(type?.sizes ?? ["weight"]);
  const [item, setItem] = useState(type?.item ?? "piece");
  const [words, setWords] = useState(type?.words.join(", ") ?? "");
  const [examples, setExamples] = useState<OptionDraft[]>(() => (type?.presets ?? []).map((preset, index) => ({ ...blankOption(`example-${index}`), ...presetFields(preset) })));
  const [added, setAdded] = useState(0);
  const [isActive, setIsActive] = useState(type?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const wordList = [...new Set(words.split(/[,\n]/).map((word) => word.trim().toLowerCase()).filter(Boolean))];
  // The type as it is being written, so the examples below follow its rules.
  const draft: ProductType = { code: type?.code ?? "", name: name.trim() || "This type", subcategory, units: chosen, sizes, item: item.trim().toLowerCase() || "piece", words: wordList, presets: [] };
  const unsuited = chosen.filter((code) => misfit({ sellingUnit: code }, draft, units));
  const nameOf = (code: string) => units.find((unit) => unit.code === code)?.name ?? code;
  const valid = !!name.trim() && !!subcategory && sizes.length > 0 && !unsuited.length && examples.every((example) => example.sellingUnit);
  const toggle = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError("");
    const fields = { name: name.trim(), units: chosen, sizes, item: draft.item, words: wordList, presets: examples.map(presetOf), isActive };
    try {
      const result = type ? await productTypesApi.update(type.code, fields) : await productTypesApi.create({ ...fields, subcategory });
      toast.success(`${result.message}: ${fields.name}`);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this product type"));
      setSaving(false);
    }
  };

  return (
    <Modal open wide onClose={onClose} busy={saving} title={type ? `Edit ${type.name}` : "Add product type"} description="Sellers choose it when they add a product, or accept it when its name is recognised."
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="type-form" className={`${ui.button} ${ui.primary}`} disabled={!valid || saving}>
          {saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} {type ? "Save changes" : "Add product type"}
        </button>
      </>}>
      <form id="type-form" onSubmit={save} className={styles.stack16}>
        <div className={ui.formGrid}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="type-name">Name</label>
            <input id="type-name" className={ui.input} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Snails" autoFocus />
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="type-subcategory">Subcategory</label>
            <select id="type-subcategory" className={ui.select} value={subcategory} disabled={!!type} onChange={(event) => setSubcategory(event.target.value)}>
              <option value="">Choose</option>
              {subcategories.map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
            </select>
            {type && <span className={ui.hint}>A type stays in its subcategory.</span>}
          </div>
        </div>

        <fieldset className={own.group}>
          <legend className={ui.label}>Sold by</legend>
          <div className={own.checks}>
            {(Object.keys(sizeKindNames) as SizeKind[]).map((kind) => (
              <label key={kind} className={own.check}><input type="checkbox" checked={sizes.includes(kind)} onChange={() => setSizes(toggle(sizes, kind))} /> {sizeKindNames[kind]}</label>
            ))}
          </div>
          <span className={ui.hint}>A rule: sellers can't use any other kind of size, such as litres for eggs.</span>
        </fieldset>

        <fieldset className={own.group}>
          <legend className={ui.label}>Recommended units <span className={ui.optional}>(optional)</span></legend>
          <div className={own.checks}>
            {units.map((unit) => (
              <label key={unit.code} className={own.check}><input type="checkbox" checked={chosen.includes(unit.code)} onChange={() => setChosen(toggle(chosen, unit.code))} /> {unit.name}</label>
            ))}
          </div>
          {unsuited.length > 0 ? <span className={own.error} role="alert">{unsuited.map(nameOf).join(", ")} can't be used for something sold by {orList(sizes.map((kind) => sizeKindNames[kind]))}. Untick it, or allow another kind of size.</span>
            : <span className={ui.hint}>{chosen.length ? `Shown first, in this order: ${chosen.map(nameOf).join(", ")}. ` : ""}Sellers can still use the others.</span>}
        </fieldset>

        <div className={ui.formGrid}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="type-item">A pack of it holds</label>
            <input id="type-item" className={ui.input} maxLength={40} list="type-items" value={item} onChange={(event) => setItem(event.target.value)} placeholder="e.g. egg" aria-describedby="type-item-hint" />
            <datalist id="type-items">{units.filter((unit) => unit.category === "packaging" || unit.category === "individual").map((unit) => <option key={unit.code} value={unit.code}>{unit.name}</option>)}</datalist>
            <span id="type-item-hint" className={ui.hint}>One of them, in the singular: "egg" gives "Tray of 30 eggs".</span>
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="type-words">Words in product names <span className={ui.optional}>(optional)</span></label>
            <textarea id="type-words" className={ui.textarea} rows={2} value={words} onChange={(event) => setWords(event.target.value)} placeholder="e.g. snail, giant snail" aria-describedby="type-words-hint" />
            <span id="type-words-hint" className={ui.hint}>With commas between. Local names help. The seller always confirms the suggestion.</span>
          </div>
        </div>

        <fieldset className={own.group}>
          <legend className={ui.label}>Usual sizes <span className={ui.optional}>(optional)</span></legend>
          <span className={ui.hint}>Buttons in the seller's form that fill in an option. They never carry a price.</span>
          {examples.map((example, index) => (
            <Example key={example.key} draft={example} type={draft} units={units} position={index + 1}
              onSet={(fields) => setExamples((current) => current.map((entry) => (entry.key === example.key ? { ...entry, ...fields } : entry)))}
              onRemove={() => setExamples((current) => current.filter((entry) => entry.key !== example.key))} />
          ))}
          <div><button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={examples.length >= MAX_PRESETS}
            onClick={() => { setExamples((current) => [...current, blankOption(`added-${added}`)]); setAdded(added + 1); }}><PlusIcon aria-hidden="true" /> Add a size</button></div>
        </fieldset>

        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>Offer this type to sellers</span><span className={ui.cellSecondary}>Off: new products can't choose it. Products that have it are unchanged.</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

interface ExampleProps { draft: OptionDraft; type: ProductType; units: SellingUnit[]; position: number; onSet: (fields: Partial<OptionDraft>) => void; onRemove: () => void }

/** One usual size: the same unit and size fields sellers get, with what it will read as. */
function Example({ draft, type, units, position, onSet, onRemove }: ExampleProps) {
  const id = useId();
  const label = shownLabel(draft, units, type) || `Size ${position}`;
  const problem = draft.sellingUnit ? misfit(presetOf(draft), type, units) : null;
  return (
    <div className={own.example} role="group" aria-label={label}>
      <div className={own.exampleHead}>
        <strong>{label}</strong>
        <button type="button" className={ui.iconButton} onClick={onRemove} aria-label={`Remove ${label}`} title="Remove"><Trash2Icon aria-hidden="true" /></button>
      </div>
      <div className={own.exampleFields}><PackageFields draft={draft} onSet={onSet} units={units} type={type} field={fieldsFor(id, {})} lists /></div>
      {problem && <span className={own.error} role="alert">{problem}</span>}
    </div>
  );
}

interface SubcategoriesProps { subcategories: ManagedSubcategory[]; categories: { slug: string; name: string }[]; onClose: () => void; onSaved: () => void }

/** Every subcategory under its category, to rename or switch off, and a form to add one. State: the one being renamed, the new one, saving and the error. */
function SubcategoriesModal({ subcategories, categories, onClose, onSaved }: SubcategoriesProps) {
  const [renaming, setRenaming] = useState<{ code: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  /** Saves one change and refreshes the list behind this dialog, which stays open. @returns whether it was saved. */
  const run = async (change: () => Promise<{ message: string }>) => {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      toast.success((await change()).message);
      onSaved();
      return true;
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this subcategory"));
      return false;
    } finally { setBusy(false); }
  };
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim() && category && await run(() => productTypesApi.createSubcategory({ name: name.trim(), category }))) setName("");
  };
  const rename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (renaming?.name.trim() && await run(() => productTypesApi.updateSubcategory(renaming.code, { name: renaming.name.trim() }))) setRenaming(null);
  };

  return (
    <Modal open wide onClose={onClose} busy={busy} title="Subcategories" description="Each one is part of a category and holds its product types. Shoppers still browse by category."
      footer={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Close</button>}>
      <div className={styles.stack16}>
        {error && <Notice tone="error">{error}</Notice>}
        {categories.filter(({ slug }) => subcategories.some((entry) => entry.category === slug)).map(({ slug, name: title }) => (
          <section key={slug}>
            <h3 className={own.category}>{title}</h3>
            <ul className={own.list}>
              {subcategories.filter((entry) => entry.category === slug).map((entry) => (
                <li key={entry.code}>
                  {renaming?.code === entry.code ? (
                    <form className={own.rename} onSubmit={rename}>
                      <input className={ui.input} maxLength={60} value={renaming.name} onChange={(event) => setRenaming({ code: entry.code, name: event.target.value })} aria-label={`New name for ${entry.name}`} autoFocus />
                      <button type="submit" className={`${ui.button} ${ui.primary} ${ui.small}`} disabled={busy || !renaming.name.trim()}>Save</button>
                      <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setRenaming(null)} disabled={busy}>Cancel</button>
                    </form>
                  ) : <>
                    <span>{entry.name}</span>
                    <button type="button" className={ui.iconButton} onClick={() => setRenaming({ code: entry.code, name: entry.name })} disabled={busy} aria-label={`Rename ${entry.name}`} title="Rename"><PencilIcon aria-hidden="true" /></button>
                    <input type="checkbox" role="switch" className={ui.switch} checked={entry.isActive} disabled={busy} aria-label={`Offer ${entry.name} to sellers`} onChange={(event) => { const isActive = event.target.checked; void run(() => productTypesApi.updateSubcategory(entry.code, { isActive })); }} />
                  </>}
                </li>
              ))}
            </ul>
          </section>
        ))}
        <form onSubmit={add} className={styles.stack16}>
          <h3 className={own.category}>Add a subcategory</h3>
          <div className={ui.formGrid}>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="subcategory-name">Name</label>
              <input id="subcategory-name" className={ui.input} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Gift hampers" />
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="subcategory-category">Category</label>
              <select id="subcategory-category" className={ui.select} value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">Choose</option>
                {categories.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.name}</option>)}
              </select>
            </div>
          </div>
          <div><button type="submit" className={`${ui.button} ${ui.primary} ${ui.small}`} disabled={busy || !name.trim() || !category}><PlusIcon aria-hidden="true" /> Add subcategory</button></div>
        </form>
      </div>
    </Modal>
  );
}
