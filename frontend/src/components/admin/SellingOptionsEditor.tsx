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
 *
 * Pre-orders: "Product availability" says whether an option is in stock, on pre-order or unavailable. On pre-order shows
 * PreorderFields (dates, limits, price and note). While customers wait, its availability and expected dates are locked:
 * the Pre-orders page changes the date, because it also tells them. The server refuses it in any case.
 */
import { useId, type ReactNode } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import type { Availability, MeasurementUnit } from "../../types";
import type { UnitCategory } from "../../frontApisRoute/sellingUnits";
import { blankOption, shownLabel, waitingFor, type OptionDraft, type OptionErrors, type PreorderDraft, type SellingUnit } from "../../utils/optionForm";
import { MAX_PER_PRODUCT } from "../../utils/orderLimits";
import { addDays, MAX_PREORDER_DAYS, MAX_PREORDER_NOTE, today } from "../../utils/preorders";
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

const availabilityNotes: Record<Availability, string> = {
  "in-stock": "Shoppers can buy what you have in stock.",
  "pre-order": "Shoppers order now and get it when it arrives.",
  unavailable: "Shoppers see it, but can't order it.",
};
type Control = { id: string; "aria-invalid": true | undefined; "aria-describedby": string | undefined };
type Field = (key: keyof OptionErrors, title: ReactNode, control: (props: Control) => ReactNode, hint?: ReactNode) => ReactNode;
const optional = <span className={ui.optional}>(optional)</span>;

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
  const waiting = waitingFor(draft.saved);
  const validStock = draft.stock.trim() !== "" && Number.isInteger(stock) && stock >= 0;
  const price = Number(draft.price), was = Number(draft.originalPrice);
  const discount = draft.originalPrice.trim() && was > price && price > 0 ? Math.round(((was - price) / was) * 100) : 0;

  const field: Field = (key, title, control, hint) => {
    const note = errors[key] ?? hint;
    return (
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-${key}`}>{title}</label>
        {control({ id: `${id}-${key}`, "aria-invalid": errors[key] ? true : undefined, "aria-describedby": note ? `${id}-${key}-note` : undefined })}
        {note && <span id={`${id}-${key}-note`} className={errors[key] ? styles.error : ui.hint} role={errors[key] ? "alert" : undefined}>{note}</span>}
      </div>
    );
  };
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
          {!draft.isActive ? <Badge tone="neutral">Not on sale</Badge> : validStock && <StockBadge stock={stock} threshold={threshold} availability={draft.availability} />}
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
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-availability`}>Product availability</label>
          <select id={`${id}-availability`} className={ui.select} value={draft.availability} disabled={waiting > 0} aria-describedby={`${id}-availability-note`} onChange={(event) => onSet({ availability: event.target.value as Availability })}>
            <option value="in-stock">In stock</option>
            <option value="pre-order">On pre-order</option>
            <option value="unavailable">Not available</option>
          </select>
          <span id={`${id}-availability-note`} className={ui.hint}>{waiting ? `Customers are waiting for ${waiting}. Record what arrives on the Pre-orders page.` : availabilityNotes[draft.availability]}</span>
        </div>
        {field("stock", "Stock", (props) => (
          <input {...props} className={`${ui.input} ${ui.num}`} type="number" min={0} step={1} inputMode="numeric" value={draft.stock} onChange={(event) => onSet({ stock: event.target.value })} />
        ), draft.saved && validStock && stock !== draft.saved.stock ? `Was ${draft.saved.stock}.` : draft.availability === "pre-order" ? "Stays 0 until the goods arrive." : `How many ${label ? `"${label}"` : "of this option"} you have.`)}
        {field("sku", <>SKU {optional}</>, (props) => (
          <input {...props} className={ui.input} maxLength={40} value={draft.sku} onChange={(event) => onSet({ sku: event.target.value })} placeholder="Your own code" />
        ))}
      </div>

      {draft.availability === "pre-order" && (
        <PreorderFields draft={draft.preorder} waiting={waiting} field={field} onSet={(fields) => onSet({ preorder: { ...draft.preorder, ...fields } })} />
      )}

      <div className={styles.switches}>
        {!measured && draft.packageQuantity.trim() !== "" && (
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>The size is approximate</span><span className={ui.cellSecondary}>Shoppers see "about", for baskets and other containers that vary</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={draft.approximate} onChange={(event) => onSet({ approximate: event.target.checked })} />
          </label>
        )}
        {draft.availability === "pre-order" && (
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>Take new pre-orders</span><span className={ui.cellSecondary}>Off: no new ones, and those already placed go on</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={!draft.preorder.paused} onChange={(event) => onSet({ preorder: { ...draft.preorder, paused: !event.target.checked } })} />
          </label>
        )}
        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>{draft.availability === "in-stock" ? "Available to shoppers" : "Show to shoppers"}</span><span className={ui.cellSecondary}>Off: shoppers no longer see this option</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={draft.isActive} onChange={(event) => onSet({ isActive: event.target.checked })} />
        </label>
      </div>
    </fieldset>
  );
}

interface PreorderFieldsProps { draft: PreorderDraft; waiting: number; field: Field; onSet: (fields: Partial<PreorderDraft>) => void }

/** A pre-order's dates, limits, price and note. The expected dates are locked while customers wait (waiting > 0). */
function PreorderFields({ draft, waiting, field, onSet }: PreorderFieldsProps) {
  const noteId = useId();
  const tomorrow = addDays(today(), 1), last = addDays(today(), MAX_PREORDER_DAYS);
  const day = (key: "expectedFrom" | "expectedTo" | "opensAt" | "closesAt", limits: { min?: string; max?: string }, locked = false) => (props: Control) => (
    <input {...props} {...limits} type="date" className={ui.input} value={draft[key]} disabled={locked} onChange={(event) => onSet({ [key]: event.target.value })} />
  );
  const count = (key: "limit" | "perCustomer", placeholder: string) => (props: Control) => (
    <input {...props} className={`${ui.input} ${ui.num}`} type="number" min={1} step={1} inputMode="numeric" value={draft[key]} placeholder={placeholder} onChange={(event) => onSet({ [key]: event.target.value })} />
  );
  return (
    <div className={styles.preorder}>
      <h4 className={styles.subtitle}>Pre-order details</h4>
      {waiting > 0 && <Notice tone="info">To change the expected date, use the Pre-orders page. It tells the customers who are waiting.</Notice>}
      <div className={styles.grid}>
        {field("expectedFrom", "Expected on", day("expectedFrom", { min: tomorrow, max: last }, waiting > 0))}
        {field("expectedTo", <>Or up to {optional}</>, day("expectedTo", { min: draft.expectedFrom || tomorrow, max: last }, waiting > 0), "If you only know the period.")}
        {field("opensAt", <>Opens on {optional}</>, day("opensAt", { max: draft.closesAt || last }), "Left blank: right away.")}
        {field("closesAt", "Closes on", day("closesAt", { min: today(), max: draft.expectedFrom || last }), "The last day to pre-order.")}
        {field("limit", "How many in total", count("limit", "e.g. 50"), "Only promise what you expect to get.")}
        {field("perCustomer", "Most per customer", count("perCustomer", "e.g. 2"), `Up to ${MAX_PER_PRODUCT}.`)}
        {field("preorderPrice", <>Price {optional}</>, (props) => (
          <div className={ui.affix}><span className={ui.affixText}>GHS</span>
            <input {...props} className={`${ui.input} ${ui.num}`} type="number" min={0} step="0.01" inputMode="decimal" value={draft.price} onChange={(event) => onSet({ price: event.target.value })} placeholder="Same price" />
          </div>
        ), "For pre-orders. Fixed for a customer once they order.")}
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={noteId}>Note for customers {optional}</label>
        <textarea id={noteId} className={ui.textarea} rows={2} maxLength={MAX_PREORDER_NOTE} value={draft.note} onChange={(event) => onSet({ note: event.target.value })} placeholder="e.g. Coming with the January harvest from Techiman." />
      </div>
    </div>
  );
}
