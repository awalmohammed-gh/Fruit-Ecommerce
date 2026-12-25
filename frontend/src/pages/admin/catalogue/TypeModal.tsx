/**
 * TypeModal: adds a product type (Rice, Eggs, Liquid milk...) or edits one. Module: pages/admin/catalogue; used by
 * AdminProductTypes. The recommended units come first in sellers' forms, but any other may be used; the kinds of size
 * are a rule the server enforces.
 * Props: type (null for a new one), subcategory (chosen for a new one), subcategories, units, onClose, onSaved.
 * API: productTypesApi.create and update.
 */
import { useId, useState, type FormEvent } from "react";
import { LoaderCircleIcon, PlusIcon, Trash2Icon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import PackageFields from "../../../components/admin/PackageFields";
import { fieldsFor } from "../../../components/admin/optionField";
import { Notice } from "../../../components/admin/States";
import { productTypesApi, type ManagedSubcategory, type ManagedType } from "../../../frontApisRoute/productTypes";
import { blankOption, presetFields, presetOf, shownLabel, type OptionDraft, type SellingUnit } from "../../../utils/optionForm";
import { misfit, orList, sizeKindNames, type ProductType } from "../../../utils/productTypes";
import type { SizeKind } from "../../../utils/sellingOptions";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";
import own from "./taxonomy.module.css";

const MAX_PRESETS = 10;

interface TypeModalProps { type: ManagedType | null; subcategory?: string; subcategories: ManagedSubcategory[]; units: SellingUnit[]; onClose: () => void; onSaved: () => void }

/** Adds a type or edits one. State: the form (words as typed, examples as option drafts), saving and the error. */
export default function TypeModal({ type, subcategory: start = "", subcategories, units, onClose, onSaved }: TypeModalProps) {
  const [name, setName] = useState(type?.name ?? "");
  const [subcategory, setSubcategory] = useState(type?.subcategory ?? start);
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
