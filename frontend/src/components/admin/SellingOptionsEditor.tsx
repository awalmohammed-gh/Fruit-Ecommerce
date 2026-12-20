/**
 * SellingOptionsEditor: the "Product selling options" part of a product form. One card per way the product is sold
 * (a 5kg bag, a 25kg bag, one olonka), each with its own unit, size, price, stock and SKU.
 * Module: components/admin. Reused by pages/seller/SellerProductForm.tsx and pages/admin/AdminProductForm.tsx.
 *
 * Props: drafts and onChange (the parent keeps what is typed, utils/optionForm.ts), units (the selling units to choose
 * from; null while loading), errors (by option key, shown once the parent asks), general (a message for the whole
 * list), threshold (the low-stock limit, for the status badge).
 * State: none. No requests: the parent saves, and the server checks the unit, size, prices, stock and owner again.
 * The label fills itself in from the unit and size until it is typed over; emptying it goes back to the suggestion.
 * A saved option can be switched off but not removed, because past orders refer to it; a new one can be removed.
 */
import { useId, type ReactNode } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import type { MeasurementUnit } from "../../types";
import type { UnitCategory } from "../../frontApisRoute/sellingUnits";
import { blankOption, shownLabel, type OptionDraft, type OptionErrors, type SellingUnit } from "../../utils/optionForm";
import { MAX_OPTIONS, measuredUnits, measurementLabels } from "../../utils/sellingOptions";
import { labelFromSlug } from "../../frontApisRoute/categories";
import Badge, { StockBadge } from "./Badge";
import { Notice } from "./States";
import { unitCategoryLabels } from "./unitCategories";
import ui from "./ui.module.css";
import styles from "./SellingOptionsEditor.module.css";

interface EditorProps {
  drafts: OptionDraft[];
  onChange: (change: (drafts: OptionDraft[]) => OptionDraft[]) => void;
  units: SellingUnit[] | null;
  errors: Record<string, OptionErrors>;
  general?: string | undefined;
  threshold: number;
}

export default function SellingOptionsEditor({ drafts, onChange, units, errors, general, threshold }: EditorProps) {
  const set = (key: string, fields: Partial<OptionDraft>) => onChange((current) => current.map((draft) => (draft.key === key ? { ...draft, ...fields } : draft)));
  // The key only has to differ from the other options' keys (saved options use their ID).
  const add = () => onChange((current) => [...current, blankOption(`new-${Math.max(0, ...current.map((draft) => Number(/^new-(\d+)$/.exec(draft.key)?.[1] ?? 0))) + 1}`)]);

  return (
    <div className={styles.list}>
      {drafts.map((draft, index) => (
        <OptionCard key={draft.key} draft={draft} position={index + 1} units={units ?? []} errors={errors[draft.key] ?? {}} threshold={threshold}
          onSet={(fields) => set(draft.key, fields)}
          onRemove={!draft.saved && drafts.length > 1 ? () => onChange((current) => current.filter((entry) => entry.key !== draft.key)) : undefined} />
      ))}
      {general && <Notice tone="error">{general}</Notice>}
      <div className={styles.foot}>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={add} disabled={drafts.length >= MAX_OPTIONS}>
          <PlusIcon aria-hidden="true" /> Add another selling option
        </button>
        <span className={ui.hint}>{drafts.length >= MAX_OPTIONS ? `Up to ${MAX_OPTIONS} options, including ones switched off.` : "For example a bigger bag, or the same product by the crate."}</span>
      </div>
    </div>
  );
}

interface CardProps {
  draft: OptionDraft; position: number; units: SellingUnit[]; errors: OptionErrors; threshold: number;
  onSet: (fields: Partial<OptionDraft>) => void; onRemove: (() => void) | undefined;
}

/** One option's fields. Choosing a measured unit (kilogram, litre...) sets its measurement; other units may leave the size out. */
function OptionCard({ draft, position, units, errors, threshold, onSet, onRemove }: CardProps) {
  const id = useId();
  const measured = measuredUnits[draft.sellingUnit];
  const label = shownLabel(draft, units);
  const name = label || `Option ${position}`;
  const unit = units.find((entry) => entry.code === draft.sellingUnit);
  const categories = [...new Set(units.map((entry) => entry.category))];
  const stock = Number(draft.stock);
  const validStock = draft.stock.trim() !== "" && Number.isInteger(stock) && stock >= 0;
  const price = Number(draft.price), was = Number(draft.originalPrice);
  const discount = draft.originalPrice.trim() && was > price && price > 0 ? Math.round(((was - price) / was) * 100) : 0;

  const field = (key: keyof OptionErrors, title: ReactNode, control: (props: { id: string; "aria-invalid": true | undefined; "aria-describedby": string | undefined }) => ReactNode, hint?: ReactNode) => {
    const note = errors[key] ?? hint;
    return (
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-${key}`}>{title}</label>
        {control({ id: `${id}-${key}`, "aria-invalid": errors[key] ? true : undefined, "aria-describedby": note ? `${id}-${key}-note` : undefined })}
        {note && <span id={`${id}-${key}-note`} className={errors[key] ? styles.error : ui.hint} role={errors[key] ? "alert" : undefined}>{note}</span>}
      </div>
    );
  };
  const optional = <span className={ui.optional}>(optional)</span>;
  const money = (key: "price" | "originalPrice") => (props: { id: string }) => (
    <div className={ui.affix}><span className={ui.affixText}>GHS</span>
      <input {...props} className={`${ui.input} ${ui.num}`} type="number" min={0} step="0.01" inputMode="decimal" value={draft[key]} onChange={(event) => onSet({ [key]: event.target.value })} placeholder={key === "price" ? "0.00" : "If reduced"} />
    </div>
  );

  return (
    <fieldset className={`${styles.option} ${draft.isActive ? "" : styles.off}`} aria-label={`Selling option ${position}: ${name}`}>
      <div className={styles.head}>
        <h3 className={styles.title}>{name}</h3>
        <div className={styles.status}>
          {discount > 0 && <Badge tone="deal" dot={false}>{discount}% off</Badge>}
          {!draft.isActive ? <Badge tone="neutral">Not on sale</Badge> : validStock && <StockBadge stock={stock} threshold={threshold} />}
          {onRemove && <button type="button" className={ui.iconButton} onClick={onRemove} aria-label={`Remove ${name}`} title="Remove"><Trash2Icon aria-hidden="true" /></button>}
        </div>
      </div>

      <div className={styles.grid}>
        {field("sellingUnit", "Sold by the", (props) => (
          <select {...props} className={ui.select} value={draft.sellingUnit} onChange={(event) => onSet({
            sellingUnit: event.target.value,
            measurementUnit: measuredUnits[event.target.value] ?? (measured ? "" : draft.measurementUnit),
            // "500" grams says nothing about the size of a bag.
            ...(measured && !measuredUnits[event.target.value] ? { packageQuantity: "" } : {}),
          })}>
            <option value="">{units.length ? "Choose a unit" : "Loading units…"}</option>
            {draft.sellingUnit && !unit && <option value={draft.sellingUnit}>{labelFromSlug(draft.sellingUnit)}</option>}
            {categories.map((category) => (
              <optgroup key={category} label={unitCategoryLabels[category as UnitCategory] ?? category}>
                {units.filter((entry) => entry.category === category).map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
              </optgroup>
            ))}
          </select>
        ))}
        {field("packageQuantity", measured ? `How many ${(unit?.name ?? draft.sellingUnit).toLowerCase()}s` : <>Size of one {optional}</>, (props) => (
          <input {...props} className={`${ui.input} ${ui.num}`} type="number" min={0} step="any" inputMode="decimal" value={draft.packageQuantity} onChange={(event) => onSet({ packageQuantity: event.target.value })} placeholder={measured ? "e.g. 1" : "e.g. 25"} />
        ))}
        {!measured && field("measurementUnit", <>Measured in {optional}</>, (props) => (
          <select {...props} className={ui.select} value={draft.measurementUnit} onChange={(event) => onSet({ measurementUnit: event.target.value as MeasurementUnit | "" })}>
            <option value="">No size</option>
            {(Object.keys(measurementLabels) as MeasurementUnit[]).map((key) => <option key={key} value={key}>{measurementLabels[key]}</option>)}
          </select>
        ))}
        {field("label", "Name shoppers see", (props) => (
          <input {...props} className={ui.input} maxLength={40} value={label} onChange={(event) => onSet({ label: event.target.value, labelEdited: true })}
            onBlur={() => { if (draft.labelEdited && !draft.label.trim()) onSet({ labelEdited: false }); }} placeholder="e.g. 5kg bag" />
        ), draft.labelEdited ? undefined : "Filled in from the unit and size.")}
        {field("price", "Selling price", money("price"))}
        {field("originalPrice", "Original price", money("originalPrice"))}
        {field("stock", "Stock", (props) => (
          <input {...props} className={`${ui.input} ${ui.num}`} type="number" min={0} step={1} inputMode="numeric" value={draft.stock} onChange={(event) => onSet({ stock: event.target.value })} />
        ), draft.saved && validStock && stock !== draft.saved.stock ? `Was ${draft.saved.stock}.` : `How many ${label ? `"${label}"` : "of this option"} you have.`)}
        {field("sku", <>SKU {optional}</>, (props) => (
          <input {...props} className={ui.input} maxLength={40} value={draft.sku} onChange={(event) => onSet({ sku: event.target.value })} placeholder="Your own code" />
        ))}
      </div>

      <div className={styles.switches}>
        {!measured && draft.packageQuantity.trim() !== "" && (
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>The size is approximate</span><span className={ui.cellSecondary}>Shoppers see "about", for baskets and other containers that vary</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={draft.approximate} onChange={(event) => onSet({ approximate: event.target.checked })} />
          </label>
        )}
        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>Available to shoppers</span><span className={ui.cellSecondary}>Off: shoppers no longer see this option</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={draft.isActive} onChange={(event) => onSet({ isActive: event.target.checked })} />
        </label>
      </div>
    </fieldset>
  );
}
