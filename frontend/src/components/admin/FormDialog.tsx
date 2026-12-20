/**
 * FormDialog: a dialog that saves one thing. NumberField and TextField: its labelled inputs. Module: components/admin.
 * Built on Modal, so focus, Escape and the backdrop behave the same; it can't be closed while a save runs.
 * Used by the finance pages, rider payments and the seller's payment details.
 */
import { useId, type FormEvent, type ReactNode } from "react";
import { LoaderCircleIcon } from "lucide-react";
import Modal from "./Modal";
import { Notice } from "./States";
import ui from "./ui.module.css";
import styles from "../../pages/admin/pages.module.css";

interface FormDialogProps {
  title: string; description?: ReactNode; submitLabel: string; busy: boolean; error: string;
  /** The form isn't complete yet, so it can't be sent. */
  disabled?: boolean; danger?: boolean; wide?: boolean; onClose: () => void; onSubmit: () => void; children: ReactNode;
}

export default function FormDialog({ title, description, submitLabel, busy, error, disabled = false, danger = false, wide = false, onClose, onSubmit, children }: FormDialogProps) {
  const form = useId();
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!disabled && !busy) onSubmit();
  };
  return (
    <Modal open onClose={onClose} busy={busy} wide={wide} title={title} description={description}
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" form={form} className={`${ui.button} ${danger ? ui.danger : ui.primary}`} disabled={disabled || busy}>{busy && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} {submitLabel}</button>
      </>}>
      <form id={form} onSubmit={send} className={styles.stack16} noValidate>
        {children}
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

interface FieldProps { label: ReactNode; value: string; onChange: (value: string) => void; hint?: ReactNode; placeholder?: string; disabled?: boolean; autoFocus?: boolean; invalid?: boolean }

/** A number with its unit beside it: "GHS" before an amount, "%" after a percentage. */
export function NumberField({ label, value, onChange, hint, placeholder, disabled, autoFocus, invalid, unit }: FieldProps & { unit: "GHS" | "%" | "days" }) {
  const id = useId();
  return (
    <div className={ui.field}>
      <label className={ui.label} htmlFor={id}>{label}</label>
      <div className={ui.affix}>
        <span className={ui.affixText}>{unit}</span>
        <input id={id} className={`${ui.input} ${ui.num}`} type="number" style={unit === "days" ? { paddingLeft: 54 } : undefined} step={unit === "days" ? 1 : "0.01"} inputMode="decimal" value={value} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus}
          onChange={(event) => onChange(event.target.value)} aria-invalid={invalid || undefined} aria-describedby={hint ? `${id}-hint` : undefined} />
      </div>
      {hint && <span id={`${id}-hint`} className={ui.hint}>{hint}</span>}
    </div>
  );
}

export function TextField({ label, value, onChange, hint, placeholder, disabled, autoFocus, max = 300, lines = 1, type = "text", autoComplete = "off" }: FieldProps & { max?: number; lines?: number; type?: "text" | "password" | "tel"; autoComplete?: string }) {
  const id = useId();
  const props = { id, value, placeholder, disabled, autoFocus, maxLength: max, "aria-describedby": hint ? `${id}-hint` : undefined };
  return (
    <div className={ui.field}>
      <label className={ui.label} htmlFor={id}>{label}</label>
      {lines > 1 ? <textarea {...props} className={ui.textarea} rows={lines} onChange={(event) => onChange(event.target.value)} />
        : <input {...props} type={type} autoComplete={autoComplete} className={ui.input} onChange={(event) => onChange(event.target.value)} />}
      {hint && <span id={`${id}-hint`} className={ui.hint}>{hint}</span>}
    </div>
  );
}

interface RadioListProps<T extends string> { label: string; value: T | ""; onChange: (value: T) => void; disabled?: boolean; choices: { value: T; label: string; hint?: string }[] }

/** A few answers with an explanation each, all in view. */
export function RadioList<T extends string>({ label, value, onChange, disabled, choices }: RadioListProps<T>) {
  const name = useId();
  return (
    <div className={ui.field}>
      <span className={ui.label} id={name}>{label}</span>
      <div className={styles.choiceList} role="radiogroup" aria-labelledby={name}>
        {choices.map((choice) => (
          <label key={choice.value} className={styles.choice}>
            <input type="radio" name={name} checked={value === choice.value} disabled={disabled} onChange={() => onChange(choice.value)} />
            <span className={styles.choiceMain}><span className={ui.cellPrimary}>{choice.label}</span>{choice.hint && <span className={ui.cellSecondary}>{choice.hint}</span>}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
