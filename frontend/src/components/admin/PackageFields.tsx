/**
 * PackageFields: what an option is sold in, and the size of one. Every answer is in view as a button (Choices.tsx), with
 * a line saying what to do. A size that isn't there can be typed beside the others.
 * Module: components/admin. Reused by SellingOptionsEditor.tsx (a seller's options) and pages/admin/AdminProductTypes.tsx
 * (a type's example options).
 *
 * Props: draft and onSet (the parent keeps what is chosen), units (those offered), type (the product's type, or null when
 * it isn't known), field (makes a labelled field with its error, optionField.tsx), lists (short drop-down lists without
 * directions, for the administrators' examples). No requests. State: only the size being typed (SizeChoices).
 * What is shown, each question following the one before it:
 * - "Package or unit": a bag, a bottle, a kilogram. With a type, its recommended ones come first, and those the server
 *   would refuse are left out.
 * - "Measured in": kilograms, litres..., a number of items (12 bottles of 500ml), small/medium/large, or no size.
 *   Containers without a standard size (a basket, a sack) don't offer "no size" once the type is known.
 * - "Size": the type's usual sizes first, then round ones (utils/packageSizes.ts). Optional where the server takes none.
 * What an option already has stays among the answers, so nothing changes by itself.
 */
import { useState } from "react";
import type { MeasurementUnit, SizeName } from "../../types";
import type { UnitCategory } from "../../frontApisRoute/sellingUnits";
import { labelFromSlug } from "../../frontApisRoute/categories";
import { unitFields, type OptionDraft, type PackKind, type SellingUnit } from "../../utils/optionForm";
import { amountChoices, countChoices, usualItem, usualMeasure, type Choices as Sizes } from "../../utils/packageSizes";
import { misfit, type ProductType, type Sized } from "../../utils/productTypes";
import { MAX_ITEMS, measuredUnits, measurementLabels, pluralOf, sizeKindOf, unstandardUnits } from "../../utils/sellingOptions";
import Choices from "./Choices";
import { optional, type Control, type Field } from "./optionField";
import { unitCategoryLabels } from "./unitCategories";
import ui from "./ui.module.css";
import styles from "./SellingOptionsEditor.module.css";

const sizeNames: Record<SizeName, string> = { small: "Small", medium: "Medium", large: "Large" };
/** The ways to give a size that aren't a measurement. */
const otherWays: Record<Exclude<PackKind, "amount">, string> = { items: "Number of items inside", named: "Small, medium or large", none: "No size" };
const isMeasurement = (value: string): value is MeasurementUnit => value in measurementLabels;
/** "25 kg", "500 ml", "12" */
const amountText = (size: number, measurement: MeasurementUnit) => (measurement === "pieces" ? String(size) : `${size} ${measurement === "l" ? "L" : measurement}`);

interface SizeProps {
  control: Control; value: string; sizes: Sizes; type: ProductType | null; text: (size: number) => string;
  /** What it says while nothing is chosen. */
  empty: string; optional?: boolean; lists: boolean;
  /** The question beside the box for a size that isn't offered, and what is written after it ("kg"). */
  other: string; suffix?: string;
  min: number; max?: number; whole?: boolean; onChange: (value: string) => void;
}

/** Sizes to tap, and a box to type another. */
function SizeChoices({ control, value, sizes: { usual, others }, type, text, empty, optional: canSkip = false, lists, other, suffix, min, max, whole, onChange }: SizeProps) {
  const size = Number(value), blank = value.trim() === "";
  const offered = !blank && (usual.includes(size) || others.includes(size));
  // What is being typed stays in the box even when it is also one of the buttons: "2" on the way to "25".
  const [typed, setTyped] = useState("");
  const inBox = typed === value ? typed : offered ? "" : value;
  const choices = (list: number[]) => list.map((entry) => ({ value: String(entry), label: text(entry) }));
  const groups = [
    // A list must hold what is chosen; beside buttons, the box shows it.
    ...(lists && !blank && !offered ? [{ choices: [{ value, label: Number.isFinite(size) ? text(size) : value }] }] : []),
    ...(usual.length ? [{ title: type ? `Usual for ${type.name}` : "Usual", choices: choices(usual) }, { title: "Other sizes", choices: choices(others) }] : [{ choices: choices(others) }]),
  ];
  return (
    <div className={styles.sizes}>
      <Choices control={control} value={offered ? String(size) : value} groups={groups} empty={empty} optional={canSkip} lists={lists} onChange={(next) => { setTyped(""); onChange(next); }} />
      <label className={styles.other}>
        <span>{other}</span>
        <input className={`${ui.input} ${ui.num}`} type="number" min={min} max={max} step={whole ? 1 : "any"} inputMode={whole ? "numeric" : "decimal"} placeholder="Type it"
          value={inBox} onChange={(event) => { setTyped(event.target.value); onChange(event.target.value); }} />
        {suffix && <span>{suffix}</span>}
      </label>
    </div>
  );
}

interface PackageFieldsProps { draft: OptionDraft; onSet: (fields: Partial<OptionDraft>) => void; units: SellingUnit[]; type: ProductType | null; field: Field; lists?: boolean }

export default function PackageFields({ draft, onSet, units, type, field, lists = false }: PackageFieldsProps) {
  const measured = measuredUnits[draft.sellingUnit];
  const unit = units.find((entry) => entry.code === draft.sellingUnit);
  const name = (unit?.name ?? draft.sellingUnit).toLowerCase();
  const suits = (option: Sized) => !type || !misfit(option, type, units);
  const unstandard = !!type && unstandardUnits.has(draft.sellingUnit);
  /** A question: its title, what to do, and its answers. */
  const ask = (key: Parameters<Field>[0], title: Parameters<Field>[1], hint: string, control: Parameters<Field>[2]) => field(key, title, control, lists ? undefined : hint, !lists);

  const choicesOf = (list: SellingUnit[]) => list.map((entry) => ({ value: entry.code, label: entry.name }));
  const recommended = (type?.units ?? []).flatMap((code) => units.find((entry) => entry.code === code) ?? []);
  const others = units.filter((entry) => !recommended.includes(entry) && (entry.code === draft.sellingUnit || suits({ sellingUnit: entry.code })));
  const unitGroups = [
    ...(draft.sellingUnit && !unit ? [{ choices: [{ value: draft.sellingUnit, label: labelFromSlug(draft.sellingUnit) }] }] : []),
    ...(type ? [{ title: `Recommended for ${type.name}`, choices: choicesOf(recommended) }] : []),
    ...[...new Set(others.map((entry) => entry.category))].map((category) => (
      { title: unitCategoryLabels[category as UnitCategory] ?? category, choices: choicesOf(others.filter((entry) => entry.category === category)) })),
  ];

  // Counting items is its own choice, so "pieces" is only a measurement where an option already has it.
  const measurements = (Object.keys(measurementLabels) as MeasurementUnit[]).filter((key) => key === draft.measurementUnit
    || (key !== "pieces" && (!type || type.sizes.includes(sizeKindOf(key)))));
  const measurementChoices = measurements.map((key) => ({ value: key as string, label: labelFromSlug(measurementLabels[key]) }));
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
    // New answers for another unit or measurement; what was typed for the last one is over.
    <SizeChoices key={`${thing} ${measurement}`} control={control} value={draft.packageQuantity} sizes={amountChoices(type, measurement, thing)} type={type} lists={lists}
      text={(size) => amountText(size, measurement)} empty={needed ? "Choose a size" : "Not said"} optional={!needed} other="Another size:" suffix={measurement === "pieces" ? undefined : measurement === "l" ? "L" : measurement}
      min={0} whole={measurement === "pieces"} onChange={(packageQuantity) => onSet({ packageQuantity })} />
  );
  const sizeHint = "Tap a size, or type yours in the box.";
  const sizeName = (title: string, needed: boolean) => ask("sizeName", needed ? title : <>{title} {optional}</>, "Tap one.", (props) => (
    <Choices control={props} value={draft.sizeName} groups={[{ choices: (Object.keys(sizeNames) as SizeName[]).map((key) => ({ value: key, label: sizeNames[key] })) }]}
      empty={needed ? "Choose a size" : "Not said"} optional={!needed} lists={lists} onChange={(value) => onSet({ sizeName: value as SizeName | "" })} />
  ));

  return (
    <>
      {ask("sellingUnit", "Package or unit", "What does a shopper get when they buy one? Tap it.", (props) => (
        <Choices control={props} value={draft.sellingUnit} groups={unitGroups} empty={units.length ? "Choose one" : "Loading…"} lists={lists} onChange={(value) => onSet(unitFields(draft, value, units, type))} />
      ))}

      {measured && ask("packageQuantity", `How many ${name}s`, sizeHint, amount(measured, true))}
      {draft.sellingUnit === "piece" && sizeName("How big they are", false)}

      {draft.sellingUnit && !measured && <>
        {ask(draft.pack === "amount" && draft.measurementUnit === "" ? "measurementUnit" : "pack", "Measured in", `How do you tell shoppers how big one ${name} is? Tap one.`, (props) => (
          <Choices control={props} value={draft.pack === "amount" ? draft.measurementUnit : draft.pack} groups={[{ choices: [...measurementChoices, ...ways.map((way) => ({ value: way, label: otherWays[way] }))] }]}
            empty="Choose one" lists={lists} onChange={chooseWay} />
        ))}
        {draft.pack === "amount" && draft.measurementUnit && ask("packageQuantity", sizeNeeded ? `Size of ${each}` : <>Size of {each} {optional}</>, sizeHint, amount(draft.measurementUnit, sizeNeeded))}
        {inside && <>
          {ask("itemCount", "How many inside", `How many are in one ${name}? Tap a number, or type yours in the box.`, (props) => (
            <SizeChoices key={draft.sellingUnit} control={props} value={draft.itemCount} sizes={countChoices(type, draft.sellingUnit)} type={type} text={String} empty="Choose a number" other="Another number:" lists={lists}
              min={2} max={MAX_ITEMS} whole onChange={(itemCount) => onSet({ itemCount })} />
          ))}
          {ask("itemUnit", "What is inside", `What does the ${name} hold? Tap it.`, (props) => (
            <Choices control={props} value={draft.itemUnit} groups={[{ choices: items.map((code) => ({ value: code, label: labelFromSlug(pluralOf(itemName(code))) })) }]} empty="Choose one" lists={lists} onChange={(itemUnit) => onSet({ itemUnit })} />
          ))}
        </>}
        {(draft.pack === "named" || (inside && draft.sizeName)) && sizeName("Which size", draft.pack === "named")}
        {(inside || draft.pack === "named") && measurements.length > 0 && <>
          {ask("measurementUnit", eachNeeded ? `Measure ${each} in` : <>Measure {each} in {optional}</>, "Tap one.", (props) => (
            <Choices control={props} value={draft.measurementUnit} groups={[{ choices: measurementChoices }]} empty={eachNeeded ? "Choose one" : "Not said"} optional={!eachNeeded} lists={lists}
              onChange={(value) => measure(value as MeasurementUnit | "")} />
          ))}
          {draft.measurementUnit && ask("packageQuantity", `Size of ${each}`, sizeHint, amount(draft.measurementUnit, true))}
        </>}
      </>}
    </>
  );
}
