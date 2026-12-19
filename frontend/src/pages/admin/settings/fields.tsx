/**
 * Form fields for the admin Settings sections (shared within pages/admin/settings): TextField (label, character count,
 * help, error, suggestions), SwitchField (an on/off switch), FieldGroup (a titled group) and SaveBar (Save and Discard,
 * pinned to the bottom of the screen while there are unsaved changes, with when the content was last saved).
 */
import { useId, type ReactNode } from "react";
import { CircleAlertIcon, CheckIcon, InfoIcon, LoaderCircleIcon, SaveIcon, type LucideIcon } from "lucide-react";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  hint?: ReactNode;
  error?: string | undefined;
  optional?: boolean;
  multiline?: boolean;
  placeholder?: string;
  /** Suggestions shown as the admin types (links). */
  options?: { value: string; label: string }[];
  className?: string;
  /** An icon inside the box, before the text (address, phone, email). */
  icon?: LucideIcon;
  /** Show the "12/160" character count. On by default. */
  count?: boolean;
  /** The browser's input type and autofill hint, for phone numbers and emails. */
  type?: "text" | "tel" | "email";
  autoComplete?: string;
}

// A labelled text input with a character count, help text and an error message.
export function TextField({ label, value, onChange, max, hint, error, optional, multiline, placeholder, options, className = "", icon: Icon, count = true, type = "text", autoComplete }: TextFieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const shared = {
    id, value, placeholder, maxLength: max,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error || hint ? noteId : undefined,
  };
  const input = <input {...shared} type={type} autoComplete={autoComplete} list={options ? `${id}-options` : undefined}
    className={`${ui.input} ${s.control} ${Icon ? s.controlWithIcon : ""} ${error ? s.invalid : ""}`} onChange={(event) => onChange(event.target.value)} />;
  return (
    <div className={`${ui.field} ${s.textField} ${className}`}>
      <div className={s.labelRow}>
        <label htmlFor={id} className={ui.label}>{label}{optional && <span className={ui.optional}> (optional)</span>}</label>
        {count && <span className={`${s.counter} ${value.length >= max ? s.counterOver : ""}`} aria-hidden="true">{value.length}/{max}</span>}
      </div>
      {multiline
        ? <textarea {...shared} rows={3} className={`${ui.textarea} ${s.control} ${error ? s.invalid : ""}`} onChange={(event) => onChange(event.target.value)} />
        : Icon ? <div className={s.controlIcon}><Icon aria-hidden="true" />{input}</div> : input}
      {options && <datalist id={`${id}-options`}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</datalist>}
      {error ? <span id={noteId} className={s.error}><CircleAlertIcon aria-hidden="true" />{error}</span>
        : hint && <span id={noteId} className={s.hint}><InfoIcon aria-hidden="true" /><span>{hint}</span></span>}
    </div>
  );
}

// "Shown on the store" style on/off switch.
export function SwitchField({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={ui.switchRow}>
      <span className={ui.cellStack}>
        <span className={ui.cellPrimary}>{label}</span>
        {hint && <span className={ui.cellSecondary}>{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className={ui.switch} checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

// A titled box that groups related fields (e.g. a button's text and link).
export function FieldGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className={s.group}>
      <legend className="sr-only">{title}</legend>
      <p className={s.groupTitle} aria-hidden="true">{title}</p>
      {children}
    </fieldset>
  );
}

// "today at 10:24 AM", "yesterday at 4:05 PM" or "12 Nov 2026 at 9:30 AM".
function savedAt(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() - offset); return d.toDateString(); };
  if (date.toDateString() === day(0)) return `today at ${time}`;
  if (date.toDateString() === day(1)) return `yesterday at ${time}`;
  return `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} at ${time}`;
}

// Ends each section; while there are unsaved changes it stays pinned to the bottom of the screen.
// updatedAt: when the saved copy last changed (the store content's save time), shown under "All changes saved".
// note: the line under "All changes saved" when there is no save time to show.
export function SaveBar({ dirty, saving, onSave, onDiscard, label = "Save changes", updatedAt, note = "Everything here matches the store." }: { dirty: boolean; saving: boolean; onSave: () => void; onDiscard: () => void; label?: string; updatedAt?: string; note?: string }) {
  const lastSaved = updatedAt ? savedAt(updatedAt) : null;
  return (
    <div className={`${s.saveBar} ${dirty || saving ? s.saveBarPinned : ""}`}>
      <span className={`${s.saveState} ${dirty ? s.saveStateDirty : ""}`} role="status">
        <span className={s.saveStateIcon} aria-hidden="true">{dirty ? <CircleAlertIcon /> : <CheckIcon />}</span>
        <span className={s.saveStateText}>
          <strong>{dirty ? "Unsaved changes" : "All changes saved"}</strong>
          <span>{dirty ? "Save to update the store, or discard to undo." : lastSaved ? `Last updated ${lastSaved}` : note}</span>
        </span>
      </span>
      <div className={s.saveButtons}>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onDiscard} disabled={!dirty || saving}>Discard</button>
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={onSave} disabled={!dirty || saving}>
          {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />} {saving ? "Saving…" : label}
        </button>
      </div>
    </div>
  );
}
