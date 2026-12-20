/**
 * ProductTypePicker: what a product is, below its category: every product type in the category as a button, under the name
 * of its subcategory, so one tap answers both.
 * TypeSuggestion: "This looks like Rice", from the product's name, for the seller to accept; or, when another type is
 * chosen, "The name sounds like Tomatoes, but Rice is chosen".
 * Module: components/admin. Reused by pages/seller/SellerProductForm.tsx and pages/admin/AdminProductForm.tsx.
 *
 * Props: catalogue (the server's list), category (a slug), value (the type's code, or ""), onChange(code), required (a
 * new product needs a type; one from before types existed may stay without), error. Suggestion: name, value, categories
 * (those that can be chosen) and onUse(category, code). No state and no requests.
 * Nothing is chosen for the seller: a suggestion applies only when they press it.
 * A category without subcategories shows nothing. The server checks the type again.
 */
import { useMemo } from "react";
import { SparklesIcon } from "lucide-react";
import { labelFromSlug } from "../../frontApisRoute/categories";
import { categoryOf, hasTypes, suggestedType, type ProductCatalogue } from "../../utils/productTypes";
import Choices from "./Choices";
import { optional } from "./optionField";
import ui from "./ui.module.css";
import styles from "./ProductTypePicker.module.css";

interface PickerProps { catalogue: ProductCatalogue; category: string; value: string; onChange: (code: string) => void; required: boolean; error?: string | undefined }

export default function ProductTypePicker({ catalogue, category, value, onChange, required, error }: PickerProps) {
  if (category && !hasTypes(catalogue, category)) return null;
  const subcategories = catalogue.subcategories.filter((entry) => entry.category === category);
  const groups = [
    ...(value && !catalogue.types.some((entry) => entry.code === value) ? [{ choices: [{ value, label: `${labelFromSlug(value)} (no longer offered)` }] }] : []),
    ...subcategories.map((entry) => ({
      // A category's only subcategory is the category itself (Fresh Fruits), so it isn't named again.
      ...(subcategories.length > 1 && { title: entry.name }),
      choices: catalogue.types.filter((type) => type.subcategory === entry.code).map((type) => ({ value: type.code, label: type.name })),
    })),
  ];
  const hint = !category ? "First tap a category. The products in it then show here."
    : required ? 'Tap what it is. It decides which packages and sizes you can choose later. Not here? Tap "Something else".'
    : value ? "Tap another one if this isn't right." : "Not set yet. Tap what it is to bring up the packages and sizes that suit it.";
  return (
    <div className={`${ui.field} ${ui.span2}`}>
      <span id="product-type-label" className={ui.label}>Product type {!required && category && optional}</span>
      <span id="product-type-note" className={ui.hint} role={error ? "alert" : undefined} style={error ? { color: "var(--gf-danger)" } : undefined}>{error ?? hint}</span>
      {category && <Choices control={{ id: "product-type", "aria-invalid": error ? true : undefined, "aria-describedby": "product-type-note" }} value={value} groups={groups} empty="Not set" optional={!required} onChange={onChange} />}
    </div>
  );
}

interface SuggestionProps { catalogue: ProductCatalogue; name: string; value: string; categories: readonly { slug: string; name: string }[]; onUse: (category: string, code: string) => void }

export function TypeSuggestion({ catalogue, name, value, categories, onUse }: SuggestionProps) {
  const type = useMemo(() => suggestedType(name, value, catalogue.types), [name, value, catalogue]);
  const category = type && categories.find((entry) => entry.slug === categoryOf(catalogue, type));
  const chosen = catalogue.types.find((entry) => entry.code === value);
  return (
    // Always present, so a screen reader announces the suggestion when it appears.
    <div role="status" className={styles.live}>
      {type && category && (
        <div className={styles.suggestion}>
          <SparklesIcon aria-hidden="true" />
          <span>{chosen ? <>The name sounds like <strong>{type.name}</strong>, but <strong>{chosen.name}</strong> is chosen.</> : <>This looks like <strong>{type.name}</strong>, in {category.name}.</>}</span>
          <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => onUse(category.slug, type.code)}>{chosen ? `Change to ${type.name}` : "Use this"}</button>
        </div>
      )}
    </div>
  );
}
