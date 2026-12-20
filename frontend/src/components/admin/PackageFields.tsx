/**
 * PackageFields: what an option is sold in, and the size of one, as lists to choose from. Nothing has to be typed unless
 * the size isn't in the list ("Not listed? Type it").
 * Module: components/admin. Reused by SellingOptionsEditor.tsx (a seller's options) and pages/admin/AdminProductTypes.tsx
 * (a type's example options).
 *
 * Props: draft and onSet (the parent keeps what is chosen), units (those offered), type (the product's type, or null when
 * it isn't known), field (makes a labelled field with its error, optionField.tsx). No requests. State: only whether a size
 * is being typed (SizeSelect).
 * What is shown, each list following the one before it:
 * - "Package or unit": a bag, a bottle, a kilogram. With a type, its recommended ones come first, and those the server
 *   would refuse are left out.
 * - "Measured in": kilograms, litres..., a number of items (12 bottles of 500ml), small/medium/large, or no size.
 *   Containers without a standard size (a basket, a sack) don't offer "no size" once the type is known.
 * - "Size": the type's usual sizes first, then round ones (utils/packageSizes.ts). Optional where the server takes none.
 * What an option already has stays in every list, so nothing changes by itself.
 */
import { useState } from "react";
import type { MeasurementUnit, SizeName } from "../../types";
import type { UnitCategory } from "../../frontApisRoute/sellingUnits";
import { labelFromSlug } from "../../frontApisRoute/categories";
import { unitFields, type OptionDraft, type PackKind, type SellingUnit } from "../../utils/optionForm";
import { amountChoices, countChoices, usualItem, usualMeasure, type Choices } from "../../utils/packageSizes";
import { misfit, type ProductType, type Sized } from "../../utils/productTypes";
import { MAX_ITEMS, measuredUnits, measurementLabels, pluralOf, sizeKindOf, unstandardUnits } from "../../utils/sellingOptions";
import { optional, type Control, type Field } from "./optionField";
import { unitCategoryLabels } from "./unitCategories";
import ui from "./ui.module.css";

const sizeNames: Record<SizeName, string> = { small: "Small", medium: "Medium", large: "Large" };
/** The ways to give a size that aren't a measurement, as they read in the "Measured in" list. */
const otherWays: Record<Exclude<PackKind, "amount">, string> = { items: "Number of items inside", named: "Small, medium or large", none: "No size" };
const isMeasurement = (value: string): value is MeasurementUnit => value in measurementLabels;
/** "25 kg", "500 ml", "12" */
const amountText = (size: number, measurement: MeasurementUnit) => (measurement === "pieces" ? String(size) : `${size} ${measurement === "l" ? "L" : measurement}`);

interface SizeSelectProps {
  control: Control; value: string; choices: Choices; type: ProductType | null; text: (size: number) => string;
  /** What the list says while nothing is chosen. */
  empty: string; min: number; max?: number; whole?: boolean; onChange: (value: string) => void;
}

/** A list of sizes, with a box to type one that isn't in it. */
function SizeSelect({ control, value, choices: { usual, others }, type, text, empty, min, max, whole, onChange }: SizeSelectProps) {
  const [typing, setTyping] = useState(false);
  const size = Number(value);
  const unlisted = !typing && value.trim() !== "" && !usual.includes(size) && !others.includes(size);
  const options = (sizes: number[]) => sizes.map((entry) => <option key={entry} value={String(entry)}>{text(entry)}</option>);
  return (
    <>
      <select {...control} className={ui.select} value={typing ? "type" : unlisted ? value : value.trim() && String(size)}
        onChange={(event) => { const other = event.target.value === "type"; setTyping(other); onChange(other ? "" : event.target.value); }}>
        <option value="">{empty}</option>
        {unlisted && <option value={value}>{Number.isFinite(size) ? text(size) : value}</option>}
        {usual.length ? <>
          <optgroup label={type ? `Usual for ${type.name}` : "Usual"}>{options(usual)}</optgroup>
          <optgroup label="Others">{options(others)}</optgroup>
        </> : options(others)}
        <option value="type">Not listed? Type it</option>
      </select>
      {/* Focused when it appears: the seller has just asked to type. */}
      {typing && <input autoFocus className={`${ui.input} ${ui.num}`} type="number" min={min} max={max} step={whole ? 1 : "any"} inputMode={whole ? "numeric" : "decimal"}
        aria-label="Type the size" aria-invalid={control["aria-invalid"]} value={value} onChange={(event) => onChange(event.target.value)} />}
    </>
  );
}

interface PackageFieldsProps { draft: OptionDraft; onSet: (fields: Partial<OptionDraft>) => void; units: SellingUnit[]; type: ProductType | null; field: Field }

export default function PackageFields({ draft, onSet, units, type, field }: PackageFieldsProps) {
  const measured = measuredUnits[draft.sellingUnit];
  const unit = units.find((entry) => entry.code === draft.sellingUnit);
  const name = (unit?.name ?? draft.sellingUnit).toLowerCase();
  const suits = (option: Sized) => !type || !misfit(option, type, units);
  const unstandard = !!type && unstandardUnits.has(draft.sellingUnit);

  const recommended = (type?.units ?? []).flatMap((code) => units.find((entry) => entry.code === code) ?? []);
  const others = units.filter((entry) => !recommended.includes(entry) && (entry.code === draft.sellingUnit || suits({ sellingUnit: entry.code })));
  const groups = [...new Set(others.map((entry) => entry.category))];

  // Counting items is its own choice, so "pieces" is only a measurement where an option already has it.
  const measurements = (Object.keys(measurementLabels) as MeasurementUnit[]).filter((key) => key === draft.measurementUnit
    || (key !== "pieces" && (!type || type.sizes.includes(sizeKindOf(key)))));
  const ways = (Object.keys(otherWays) as (keyof typeof otherWays)[]).filter((way) => way !== "none" || !unstandard || draft.pack === "none");
  // What a pack can hold: one of the product itself ("egg"), or a smaller package. Rice comes in bags, never in pieces.
  const packages = units.filter((entry) => !measuredUnits[entry.code] && (entry.category === "packaging" || entry.category === "individual"));
  const items = [...new Set([...(type ? [type.item] : []), "piece", ...packages.map((entry) => entry.code)])]
    .filter((code) => code !== draft.sellingUnit && suits({ sellingUnit: draft.sellingUnit, itemCount: 2, itemUnit: code, packageQuantity: 1 }));
  if (draft.itemUnit && !items.includes(draft.itemUnit)) items.unshift(draft.itemUnit);
  const itemName = (code: string) => units.find((entry) => entry.code === code)?.name.toLowerCase() ?? code;

  const inside = draft.pack === "items";
  // Bags of rice need the size of a bag; a tray of eggs doesn't need the weight of an egg.
  const eachNeeded = inside && !!type && !type.sizes.includes("count");
  const each = inside ? `each ${draft.itemUnit ? itemName(draft.itemUnit) : "item"}` : `one ${name}`;

  /** Another measurement: "25" kilograms is not 25 grams, so the size is chosen again. */
  const measure = (measurementUnit: MeasurementUnit | "") => onSet({ measurementUnit, packageQuantity: "" });
  const chooseWay = (value: string) => {
    const item = type ? usualItem(type, draft.sellingUnit) : "";
    if (value === "" || isMeasurement(value)) onSet({ pack: "amount", measurementUnit: value, packageQuantity: draft.pack === "amount" && value === draft.measurementUnit ? draft.packageQuantity : "" });
    else onSet({
      pack: value as PackKind,
      // The size of the whole package doesn't say the size of what is in it.
      ...(draft.pack === "amount" ? { packageQuantity: "", measurementUnit: value === "items" && type && !type.sizes.includes("count") ? usualMeasure(type, item) : "" } : {}),
      ...(value === "items" && !draft.itemUnit && items.includes(item) ? { itemUnit: item } : {}),
    });
  };

  // What the size is of: each thing inside, or the whole package.
  const thing = inside ? draft.itemUnit : draft.sellingUnit;
  // Without a type nothing is measured unless the seller asked for it, so then the size is needed too.
  const sizeNeeded = unstandard || !type;
  const amount = (measurement: MeasurementUnit, needed: boolean) => (control: Control) => (
    // A new list for another unit or measurement; what was typed for the last one is over.
    <SizeSelect key={`${thing} ${measurement}`} control={control} value={draft.packageQuantity} choices={amountChoices(type, measurement, thing)} type={type}
      text={(size) => amountText(size, measurement)} empty={needed ? "Choose a size" : "Not said"} min={0} whole={measurement === "pieces"} onChange={(packageQuantity) => onSet({ packageQuantity })} />
  );
  const sizeName = (title: string, needed: boolean) => field("sizeName", needed ? title : <>{title} {optional}</>, (props) => (
    <select {...props} className={ui.select} value={draft.sizeName} onChange={(event) => onSet({ sizeName: event.target.value as SizeName | "" })}>
      <option value="">{needed ? "Choose a size" : "Not said"}</option>
      {(Object.keys(sizeNames) as SizeName[]).map((key) => <option key={key} value={key}>{sizeNames[key]}</option>)}
    </select>
  ));

  return (
    <>
      {field("sellingUnit", "Package or unit", (props) => (
        <select {...props} className={ui.select} value={draft.sellingUnit} onChange={(event) => onSet(unitFields(draft, event.target.value, units, type))}>
          <option value="">{units.length ? "Choose one" : "Loading…"}</option>
          {draft.sellingUnit && !unit && <option value={draft.sellingUnit}>{labelFromSlug(draft.sellingUnit)}</option>}
          {type && recommended.length > 0 && <optgroup label={`Recommended for ${type.name}`}>{recommended.map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}</optgroup>}
          {groups.map((category) => (
            <optgroup key={category} label={unitCategoryLabels[category as UnitCategory] ?? category}>
              {others.filter((entry) => entry.category === category).map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
            </optgroup>
          ))}
        </select>
      ))}

      {measured && field("packageQuantity", `How many ${name}s`, amount(measured, true))}
      {draft.sellingUnit === "piece" && sizeName("How big they are", false)}

      {draft.sellingUnit && !measured && <>
        {field(draft.pack === "amount" && draft.measurementUnit === "" ? "measurementUnit" : "pack", "Measured in", (props) => (
          <select {...props} className={ui.select} value={draft.pack === "amount" ? draft.measurementUnit : draft.pack} onChange={(event) => chooseWay(event.target.value)}>
            {draft.pack === "amount" && !draft.measurementUnit && <option value="">Choose one</option>}
            {measurements.map((key) => <option key={key} value={key}>{labelFromSlug(measurementLabels[key])}</option>)}
            {ways.map((way) => <option key={way} value={way}>{otherWays[way]}</option>)}
          </select>
        ))}
        {draft.pack === "amount" && draft.measurementUnit && field("packageQuantity", sizeNeeded ? `Size of ${each}` : <>Size of {each} {optional}</>, amount(draft.measurementUnit, sizeNeeded))}
        {inside && <>
          {field("itemCount", "How many inside", (props) => (
            <SizeSelect key={draft.sellingUnit} control={props} value={draft.itemCount} choices={countChoices(type, draft.sellingUnit)} type={type} text={String} empty="Choose a number" min={2} max={MAX_ITEMS} whole
              onChange={(itemCount) => onSet({ itemCount })} />
          ))}
          {field("itemUnit", "What is inside", (props) => (
            <select {...props} className={ui.select} value={draft.itemUnit} onChange={(event) => onSet({ itemUnit: event.target.value })}>
              <option value="">Choose one</option>
              {items.map((code) => <option key={code} value={code}>{labelFromSlug(pluralOf(itemName(code)))}</option>)}
            </select>
          ))}
        </>}
        {(draft.pack === "named" || (inside && draft.sizeName)) && sizeName("Which size", draft.pack === "named")}
        {(inside || draft.pack === "named") && measurements.length > 0 && <>
          {field("measurementUnit", eachNeeded ? `Measure ${each} in` : <>Measure {each} in {optional}</>, (props) => (
            <select {...props} className={ui.select} value={draft.measurementUnit} onChange={(event) => measure(event.target.value as MeasurementUnit | "")}>
              <option value="">{eachNeeded ? "Choose one" : "Not said"}</option>
              {measurements.map((key) => <option key={key} value={key}>{labelFromSlug(measurementLabels[key])}</option>)}
            </select>
          ))}
          {draft.measurementUnit && field("packageQuantity", `Size of ${each}`, amount(draft.measurementUnit, true))}
        </>}
      </>}
    </>
  );
}
