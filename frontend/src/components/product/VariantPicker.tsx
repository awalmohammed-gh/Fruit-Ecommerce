/**
 * VariantPicker: chooses how a product is bought (5kg bag, 25kg bag, one olonka) on the product page.
 * Module: components/product; used by pages/ProductPage.tsx when a product has several selling options. Reusable.
 *
 * Props: options (those on sale, from the server), chosen (the chosen option's ID, or undefined), onChoose(id), and
 * lowStockAt (the admin's low-stock level). Each option shows its own stock ("18 in stock", "Only 3 left"): never
 * the total of several sizes.
 * An option on pre-order says when its goods are expected, and can be chosen to read its terms even before it opens.
 * State: none; the page keeps the choice, so it can never change by itself. Options out of stock stay in the list,
 * labelled and disabled. Native radio buttons: arrow keys move between options and screen readers read each option's
 * name, price and availability together.
 */
import { useId } from "react";
import type { ProductVariant } from "../../types";
import { preorderClosedText, shortExpected } from "../../utils/preorders";

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

interface VariantPickerProps {
  options: ProductVariant[];
  chosen: string | undefined;
  onChoose: (id: string) => void;
  lowStockAt: number;
}

export default function VariantPicker({ options, chosen, onChoose, lowStockAt }: VariantPickerProps) {
  const name = useId();
  return (
    <fieldset className="pd-options">
      <legend>Choose an option</legend>
      <div className="pd-options-grid">
        {options.map((option) => {
          const { preorder } = option;
          const out = option.stock <= 0 && preorder?.state !== "open";
          const was = option.originalPrice ?? option.price;
          return (
            <label key={option._id} className="pd-option" data-chosen={option._id === chosen || undefined} data-out={out || undefined}>
              <input type="radio" name={name} value={option._id} checked={option._id === chosen} disabled={out && !preorder} onChange={() => onChoose(option._id)} />
              <span className="pd-option-name">{option.label}</span>
              <span className="pd-option-price">{money(option.price)}{was > option.price && <> <s><span className="sr-only">was </span>{money(was)}</s></>}</span>
              {preorder ? <span className="pd-option-note">{preorderClosedText(preorder) ?? `Pre-order, ${shortExpected(preorder)}`}</span>
                : out ? <span className="pd-option-note">{option.availability === "unavailable" ? "Not available now" : "Out of stock"}</span>
                : option.stock <= lowStockAt ? <span className="pd-option-note low">Only {option.stock} left</span>
                : <span className="pd-option-note">{option.stock} in stock</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
