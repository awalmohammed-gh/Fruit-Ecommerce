/**
 * SellingOptionsEditor: the "Product selling options" part of a product form. One card per way the product is sold
 * (a 5kg bag, a 25kg bag, one olonka), each with its own unit, size, price, stock and SKU.
 * Module: components/admin. Reused by pages/seller/SellerProductForm.tsx and pages/admin/AdminProductForm.tsx.
 *
 * Props: drafts and onChange (the parent keeps what is typed, utils/optionForm.ts), units (the selling units to choose
 * from; null while loading), rules (the product's type, and whether this form changed it), errors (by option key, shown once the parent asks), general (a message for the whole
 * list), threshold (the low-stock limit, for the status badge).
 * receives (optional; sellers only): what the seller keeps of a price, shown under it (utils/commission.ts).
 * State: in each card, whether a saved option's package and size are open.
 * No requests: the parent saves, and the server checks the unit, size, prices, stock and owner again.
 * The label fills itself in from the unit and size until it is typed over; emptying it goes back to the suggestion.
 * A saved option can be switched off but not removed, because past orders refer to it; a new one can be removed.
 *
 * Pre-orders: "Product availability" says whether an option is in stock, on pre-order or unavailable. On pre-order shows
 * PreorderFields (dates, limits, price and note). While customers wait, its availability and expected dates are locked:
 * the Pre-orders page changes the date, because it also tells them. The server refuses it in any case.
 *
 * Product types: with a type, its units come first (PackageFields) and its usual sizes are buttons that fill in an option.
 * An option that doesn't suit the type says so at once, and nothing typed is cleared until the seller presses the button.
 *
 * Each card has three numbered parts, all in view: the package and size (PackageFields), the price and stock, and the
 * extras. Only a saved option's package and size wait behind "Change size", because prices are changed far more often and
 * another size goes back for review. They open by themselves when something in them is wrong.
 */
import { useId, useState, type ReactNode } from "react";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import type { Availability } from "../../types";
import { blankOption, presetFields, shownLabel, sizeOf, typeProblem, waitingFor, type OptionDraft, type OptionErrors, type PreorderDraft, type SellingUnit, type TypeRules } from "../../utils/optionForm";
import { MAX_PER_PRODUCT } from "../../utils/orderLimits";
import { addDays, MAX_PREORDER_DAYS, MAX_PREORDER_NOTE, today } from "../../utils/preorders";
import { MAX_OPTIONS, measuredUnits, optionIdentity } from "../../utils/sellingOptions";
import Badge, { StockBadge } from "./Badge";
import Choices, { type Choice } from "./Choices";
import { fieldsFor, optional, type Control, type Field } from "./optionField";
import PackageFields from "./PackageFields";
import { Notice } from "./States";
import ui from "./ui.module.css";
import styles from "./SellingOptionsEditor.module.css";

interface EditorProps {
  drafts: OptionDraft[];
  onChange: (change: (drafts: OptionDraft[]) => OptionDraft[]) => void;
  units: SellingUnit[] | null;
  rules: TypeRules;
  errors: Record<string, OptionErrors>;
  general?: string | undefined;
  threshold: number;
  receives?: ReceivesLine | undefined;
}
/** A line about what the seller keeps of this price; null when there is nothing to say. */
type ReceivesLine = (price: number, saved: string | null) => string | null;

const identityOf = (draft: OptionDraft) => optionIdentity({ sellingUnit: draft.sellingUnit, ...sizeOf(draft), label: "" });
/** A new option with nothing about its unit or size yet. */
const untouched = (draft: OptionDraft) => !draft.saved && !draft.sellingUnit && !draft.labelEdited;
const sizeFields = ["fit", "pack", "sellingUnit", "packageQuantity", "measurementUnit", "itemCount", "itemUnit", "sizeName"] as const;

export default function SellingOptionsEditor({ drafts, onChange, units, rules, errors, general, threshold, receives }: EditorProps) {
  const { type } = rules;
  const set = (key: string, fields: Partial<OptionDraft>) => onChange((current) => current.map((draft) => (draft.key === key ? { ...draft, ...fields } : draft)));
  // The key only has to differ from the other options' keys (saved options use their ID).
  const blank = (current: OptionDraft[]) => blankOption(`new-${Math.max(0, ...current.map((draft) => Number(/^new-(\d+)$/.exec(draft.key)?.[1] ?? 0))) + 1}`);
  const add = () => onChange((current) => [...current, blank(current)]);
  // A usual size fills the first option still empty, or adds one. Its price and stock are always the seller's to enter.
  const addUsual = (fields: Partial<OptionDraft>) => onChange((current) => {
    const empty = current.find(untouched);
    return empty ? current.map((draft) => (draft === empty ? { ...draft, ...fields } : draft)) : [...current, { ...blank(current), ...fields }];
  });
  const taken = new Set(drafts.map(identityOf));
  const usual = !type || !units || (drafts.length >= MAX_OPTIONS && !drafts.some(untouched)) ? [] : type.presets.flatMap((preset) => {
    const fields = presetFields(preset), draft = { ...blankOption("usual"), ...fields };
    return units.some((unit) => unit.code === preset.sellingUnit) && !taken.has(identityOf(draft)) ? [{ fields, label: shownLabel(draft, units, type) }] : [];
  });

  const starting = drafts.some(untouched);
  const usualSizes = type && usual.length > 0 && (
    <div className={styles.usual}>
      <div className={ui.cellStack}>
        <span className={ui.label} id="usual-sizes">{starting ? "Quick start" : "Usual sizes"}</span>
        <span className={ui.hint}>{starting ? `Tap a usual size for ${type.name} and we fill in part 1 for you. Or choose it yourself below.` : "Tap one to add it."}</span>
      </div>
      <div className={styles.usualList} role="group" aria-labelledby="usual-sizes">
        {usual.map(({ fields, label }) => (
          <button key={label} type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => addUsual(fields)} aria-label={`Add ${label}`}><PlusIcon aria-hidden="true" /> {label}</button>
        ))}
      </div>
    </div>
  );

  return (
    <div className={styles.list}>
      {starting && usualSizes}
      {drafts.map((draft, index) => (
        <OptionCard key={draft.key} draft={draft} position={index + 1} units={units ?? []} rules={rules} errors={errors[draft.key] ?? {}} threshold={threshold} receives={receives}
          onSet={(fields) => set(draft.key, fields)}
          onRemove={!draft.saved && drafts.length > 1 ? () => onChange((current) => current.filter((entry) => entry.key !== draft.key)) : undefined} />
      ))}
      {general && <Notice tone="error">{general}</Notice>}
      {!starting && usualSizes}
      <div className={styles.foot}>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={add} disabled={drafts.length >= MAX_OPTIONS}>
          <PlusIcon aria-hidden="true" /> Add another size
        </button>
        <span className={ui.hint}>{drafts.length >= MAX_OPTIONS ? `Up to ${MAX_OPTIONS} options, including ones switched off.` : "Do you also sell it in another size? Add it here, for example a bigger bag."}</span>
      </div>
    </div>
  );
}

const availabilities: (Choice & { value: Availability })[] = [
  { value: "in-stock", label: "In stock", hint: "Shoppers can buy what you have in stock." },
  { value: "pre-order", label: "On pre-order", hint: "Shoppers order now and get it when it arrives." },
  { value: "unavailable", label: "Not available", hint: "Shoppers see it, but can't order it." },
];
const ghs = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

interface CardProps {
  draft: OptionDraft; position: number; units: SellingUnit[]; rules: TypeRules; errors: OptionErrors; threshold: number; receives: ReceivesLine | undefined;
  onSet: (fields: Partial<OptionDraft>) => void; onRemove: (() => void) | undefined;
}

/** One option's fields, and a line with what shoppers will read. The unit and its size are PackageFields. */
function OptionCard({ draft, position, units, rules, errors, threshold, receives, onSet, onRemove }: CardProps) {
  const id = useId();
  const measured = measuredUnits[draft.sellingUnit];
  const label = shownLabel(draft, units, rules.type);
  const name = label || `Option ${position}`;
  // Shown at once, not only after a save was tried: it appears because the type changed, not because of a slip here.
  const problem = typeProblem(draft, units, rules);
  const stock = Number(draft.stock);
  const waiting = waitingFor(draft.saved);
  const validStock = draft.stock.trim() !== "" && Number.isInteger(stock) && stock >= 0;
  const price = Number(draft.price), was = Number(draft.originalPrice);
  const discount = draft.originalPrice.trim() && was > price && price > 0 ? Math.round(((was - price) / was) * 100) : 0;

  // A saved size starts folded. Once open it stays open: a choice must never make a field disappear.
  const [sizing, setSizing] = useState(!draft.saved || !draft.sellingUnit);
  if (!sizing && (problem || sizeFields.some((key) => errors[key]))) setSizing(true);

  const field = fieldsFor(id, errors);
  const money = (key: "price" | "originalPrice") => (props: { id: string }) => (
    <div className={ui.affix}><span className={ui.affixText}>GHS</span>
      <input {...props} className={`${ui.input} ${ui.num}`} type="number" min={0} step="0.01" inputMode="decimal" value={draft[key]} onChange={(event) => onSet({ [key]: event.target.value })} placeholder={key === "price" ? "0.00" : "If reduced"} />
    </div>
  );

  const part = (number: number, title: ReactNode) => <h4 className={styles.part}><span aria-hidden="true">{number}</span>{title}</h4>;
  const one = label ? `one "${label}"` : "one";
  const kept = price > 0 ? receives?.(price, draft.saved?._id ?? null) : null;

  return (
    <fieldset className={`${styles.option} ${draft.isActive ? "" : styles.off}`} aria-label={`Selling option ${position}: ${name}`}>
      <div className={styles.head}>
        <h3 className={styles.title}>{name}</h3>
        <div className={styles.status}>
          {discount > 0 && <Badge tone="deal" dot={false}>{discount}% off</Badge>}
          {!draft.isActive ? <Badge tone="neutral">Not on sale</Badge> : validStock && (draft.saved || stock > 0 || draft.availability !== "in-stock") && <StockBadge stock={stock} threshold={threshold} availability={draft.availability} />}
          {onRemove && <button type="button" className={ui.iconButton} onClick={onRemove} aria-label={`Remove ${name}`} title="Remove"><Trash2Icon aria-hidden="true" /></button>}
        </div>
      </div>

      {problem && (
        <div className={styles.problem}>
          <Notice tone="error">
            <p>{problem}</p>
            {draft.saved
              ? <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => onSet({ isActive: false })}>Stop selling this option</button>
              : <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => onSet({ ...blankOption(draft.key), price: draft.price, originalPrice: draft.originalPrice, stock: draft.stock, sku: draft.sku, availability: draft.availability, preorder: draft.preorder })}>Clear its unit and size</button>}
          </Notice>
        </div>
      )}

      {part(1, "Package and size")}
      <div className={styles.questions}>
        {sizing ? <PackageFields draft={draft} onSet={onSet} units={units} type={rules.type} field={field} /> : (
          <div className={styles.saved}>
            <span>{name}</span>
            <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setSizing(true)} aria-label={`Change the size of ${name}`}><PencilIcon aria-hidden="true" /> Change size</button>
          </div>
        )}
      </div>

      {part(2, "Price and stock")}
      <div className={styles.grid}>
        {field("price", "Selling price", money("price"), <>What a shopper pays for {one}.{kept && <strong className={styles.kept}>{kept}</strong>}</>)}
        {field("stock", "Stock", (props) => (
          <input {...props} className={`${ui.input} ${ui.num}`} type="number" min={0} step={1} inputMode="numeric" value={draft.stock} onChange={(event) => onSet({ stock: event.target.value })} />
        ), draft.saved && validStock && stock !== draft.saved.stock ? `Was ${draft.saved.stock}.` : draft.availability === "pre-order" ? "Stays 0 until the goods arrive." : `How many ${label ? `"${label}"` : "of this option"} you have.`)}
      </div>
      <div className={styles.questions}>
        <div className={ui.field}>
          <span id={`${id}-availability-label`} className={ui.label}>Product availability</span>
          <span id={`${id}-availability-note`} className={ui.hint}>{waiting ? `Customers are waiting for ${waiting}. Record what arrives on the Pre-orders page.` : "Can shoppers have it now, or later?"}</span>
          <Choices control={{ id: `${id}-availability`, "aria-describedby": `${id}-availability-note` }} value={draft.availability} disabled={waiting > 0} cards empty="Choose one"
            groups={[{ choices: availabilities }]} onChange={(value) => onSet({ availability: value as Availability })} />
        </div>
      </div>

      {draft.availability === "pre-order" && (
        <PreorderFields draft={draft.preorder} waiting={waiting} field={field} onSet={(fields) => onSet({ preorder: { ...draft.preorder, ...fields } })} />
      )}

      {draft.availability === "pre-order" && (
        <div className={styles.switches}>
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>Take new pre-orders</span><span className={ui.cellSecondary}>Off: no new ones, and those already placed go on</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={!draft.preorder.paused} onChange={(event) => onSet({ preorder: { ...draft.preorder, paused: !event.target.checked } })} />
          </label>
        </div>
      )}

      {part(3, <>Extras {optional}</>)}
      <div className={styles.grid}>
        {field("originalPrice", <>Original price {optional}</>, money("originalPrice"), "If you reduced the price. Shoppers see it crossed out.")}
        {field("label", "Name shoppers see", (props) => (
          <input {...props} className={ui.input} maxLength={40} value={label} onChange={(event) => onSet({ label: event.target.value, labelEdited: true })}
            onBlur={() => { if (draft.labelEdited && !draft.label.trim()) onSet({ labelEdited: false }); }} placeholder="e.g. 5kg bag" />
        ), draft.labelEdited ? undefined : "We fill this in from part 1. You can change it.")}
        {field("sku", <>SKU {optional}</>, (props) => (
          <input {...props} className={ui.input} maxLength={40} value={draft.sku} onChange={(event) => onSet({ sku: event.target.value })} placeholder="e.g. RICE-25" />
        ), "Your own code for it. Shoppers don't see it.")}
      </div>
      <div className={styles.switches}>
        {!measured && draft.pack !== "none" && draft.packageQuantity.trim() !== "" && (
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>The size is approximate</span><span className={ui.cellSecondary}>Shoppers see "about", for baskets and other containers that vary</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={draft.approximate} onChange={(event) => onSet({ approximate: event.target.checked })} />
          </label>
        )}
        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>{draft.availability === "in-stock" ? "Available to shoppers" : "Show to shoppers"}</span><span className={ui.cellSecondary}>Off: shoppers no longer see this option</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={draft.isActive} onChange={(event) => onSet({ isActive: event.target.checked })} />
        </label>
      </div>

      {label && draft.isActive && price > 0 && (
        <p className={styles.preview}>Shoppers see <strong>{label}</strong> for <strong>{ghs(price)}</strong>{discount > 0 && <> instead of <s>{ghs(was)}</s></>}.</p>
      )}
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
