/**
 * MoneyField: one amount in cedis, with its name and a line under it. Module: pages/admin/delivery/pricing.
 * Props: label, value (as typed), max (the most the server accepts), hint, disabled, onChange. A wrong amount is marked once
 * something is typed.
 */
import { useId, type ReactNode } from "react";
import { amount } from "../../lib/deliveryPricing";
import ui from "../../../../components/admin/ui.module.css";

export default function MoneyField({ label, value, max, hint, disabled, onChange }: { label: string; value: string; max: number; hint?: ReactNode; disabled?: boolean; onChange: (value: string) => void }) {
  const id = useId(), wrong = value.trim() !== "" && amount(value, max) === null;
  return (
    <div className={ui.field}>
      <label className={ui.label} htmlFor={id}>{label}</label>
      <input id={id} className={`${ui.input} ${ui.num}`} type="number" min={0} max={max} step="0.01" inputMode="decimal" placeholder="0.00" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} aria-invalid={wrong || undefined} aria-describedby={hint || wrong ? `${id}-hint` : undefined} />
      {(hint || wrong) && <span id={`${id}-hint`} className={ui.hint}>{wrong ? `From 0 to ${max.toLocaleString("en-GH")} cedis, with up to two decimals.` : hint}</span>}
    </div>
  );
}
