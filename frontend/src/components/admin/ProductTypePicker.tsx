/**
 * ProductTypePicker: what a product is, below its category: the subcategory, then the product type (Rice, Eggs...).
 * TypeSuggestion: "This looks like Rice", from the product's name, for the seller to accept.
 * Module: components/admin. Reused by pages/seller/SellerProductForm.tsx and pages/admin/AdminProductForm.tsx.
 *
 * Props: catalogue (the server's list), category (a slug), value (the type's code, or ""), onChange(code), required (a
 * new product needs a type; one from before types existed may stay without), error. Suggestion: name, value, categories
 * (those that can be chosen) and onUse(category, code).
 * State: the subcategory chosen before a type is; afterwards the type itself says it, so the two can't disagree.
 * Nothing is chosen for the seller: a suggestion applies only when they press it, and is hidden once a type is chosen.
 * A category without subcategories shows nothing. The server checks the type again.
 */
import { useMemo, useState } from "react";
import { SparklesIcon } from "lucide-react";
import { labelFromSlug } from "../../frontApisRoute/categories";
import { categoryOf, hasTypes, orList, recognise, sizeKindNames, type ProductCatalogue } from "../../utils/productTypes";
import ui from "./ui.module.css";
import styles from "./ProductTypePicker.module.css";

interface PickerProps { catalogue: ProductCatalogue; category: string; value: string; onChange: (code: string) => void; required: boolean; error?: string | undefined }

export default function ProductTypePicker({ catalogue, category, value, onChange, required, error }: PickerProps) {
  const [picked, setPicked] = useState("");
  if (!hasTypes(catalogue, category)) return null;
  const subcategories = catalogue.subcategories.filter((entry) => entry.category === category);
  const type = catalogue.types.find((entry) => entry.code === value);
  const only = subcategories.length === 1 ? subcategories[0]!.code : "";
  const subcategory = type?.subcategory ?? (subcategories.some((entry) => entry.code === picked) ? picked : only);
  const types = catalogue.types.filter((entry) => entry.subcategory === subcategory);
  const note = error ?? (type ? `Sold by ${orList(type.sizes.map((kind) => sizeKindNames[kind]))}.`
    : required ? "Decides which units and sizes you can choose." : "Not set yet. It brings up the units and sizes that suit the product.");

  return (
    <>
      <div className={ui.field}>
        <label className={ui.label} htmlFor="product-subcategory">Subcategory</label>
        <select id="product-subcategory" className={ui.select} value={subcategory} onChange={(event) => { setPicked(event.target.value); if (value) onChange(""); }}>
          <option value="">Select a subcategory</option>
          {subcategories.map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
        </select>
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor="product-type">Product type {!required && <span className={ui.optional}>(optional)</span>}</label>
        <select id="product-type" className={ui.select} value={value} disabled={!subcategory && !value} onChange={(event) => onChange(event.target.value)} aria-invalid={error ? true : undefined} aria-describedby="product-type-note">
          <option value="">{subcategory ? "Select a product type" : "Choose a subcategory first"}</option>
          {value && !type && <option value={value}>{labelFromSlug(value)} (no longer offered)</option>}
          {types.map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
        </select>
        <span id="product-type-note" className={ui.hint} role={error ? "alert" : undefined} style={error ? { color: "var(--gf-danger)" } : undefined}>{note}</span>
      </div>
    </>
  );
}

interface SuggestionProps { catalogue: ProductCatalogue; name: string; value: string; categories: readonly { slug: string; name: string }[]; onUse: (category: string, code: string) => void }

export function TypeSuggestion({ catalogue, name, value, categories, onUse }: SuggestionProps) {
  const type = useMemo(() => recognise(name, catalogue.types), [name, catalogue]);
  const category = type && categories.find((entry) => entry.slug === categoryOf(catalogue, type));
  return (
    // Always present, so a screen reader announces the suggestion when it appears.
    <div role="status" className={styles.live}>
      {type && category && !value && (
        <div className={styles.suggestion}>
          <SparklesIcon aria-hidden="true" />
          <span>This looks like <strong>{type.name}</strong>, in {category.name}.</span>
          <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => onUse(category.slug, type.code)}>Use this</button>
        </div>
      )}
    </div>
  );
}
