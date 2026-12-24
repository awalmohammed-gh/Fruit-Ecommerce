/**
 * DetailsCard: one group of the rider's own details, read first and changed after pressing Edit. Module:
 * pages/delivery/profile; used by DeliveryProfile.
 * Props: title, icon, text (why GreenFarm needs it), fields (which details), saved (all of them), onSave (sends only
 * what changed and returns the server's words).
 * Mistakes are shown under their field before anything is sent; what the server refuses is shown above the buttons,
 * and what was typed stays.
 */
import { useId, useRef, useState, type FormEvent } from "react";
import { LoaderCircle, Pencil, type LucideIcon } from "lucide-react";
import { inputClass } from "../../../components/Delivery/ApplicationForm";
import toast, { errorMessage } from "../../../components/toast/toast";
import { ghanaRegions } from "../../../frontApisRoute/addresses";
import type { Availability, PartnerProfileInput } from "../../../frontApisRoute/delivery";
import { AVAILABILITY_LABEL } from "../../../utils/delivery";
import { changedDetails, detailErrors, type Detail } from "../../../utils/riderProfile";
import styles from "../DeliveryProfile.module.css";

const LABELS: Record<Detail, string> = {
  phone: "Phone number", region: "Region", city: "City or area", address: "Address", digitalAddress: "GhanaPost GPS (optional)",
  availability: "When you can deliver", emergencyContactName: "Name", emergencyContactPhone: "Phone number",
};
const INPUTS: Partial<Record<Detail, { type?: string; maxLength: number; autoComplete?: string; placeholder?: string }>> = {
  phone: { type: "tel", maxLength: 25, autoComplete: "tel" }, city: { maxLength: 100 }, address: { maxLength: 200, autoComplete: "street-address" },
  digitalAddress: { maxLength: 40, placeholder: "GA-123-4567" }, emergencyContactName: { maxLength: 100, autoComplete: "off" },
  emergencyContactPhone: { type: "tel", maxLength: 25, autoComplete: "off" },
};
const shown = (name: Detail, value: string) => (name === "availability" ? AVAILABILITY_LABEL[value as Availability] : value);

interface Props {
  title: string; icon: LucideIcon; text: string; fields: readonly Detail[];
  saved: PartnerProfileInput; onSave: (changes: Partial<PartnerProfileInput>) => Promise<string>;
}
export default function DetailsCard({ title, icon: Icon, text, fields, saved, onSave }: Props) {
  const id = useId();
  const editButton = useRef<HTMLButtonElement>(null);
  // What is being typed; null while the card is only read.
  const [typed, setTyped] = useState<PartnerProfileInput | null>(null);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState("");
  const errors = typed && checked ? detailErrors(typed, fields) : {};

  const open = (editing: boolean) => { setTyped(editing ? saved : null); setChecked(false); setRefused(""); };
  const change = (name: Detail, value: string) => setTyped((details) => details && { ...details, [name]: value });

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!typed || saving) return;
    setChecked(true);
    const wrong = fields.find((name) => detailErrors(typed, fields)[name]);
    if (wrong) return document.getElementById(`${id}-${wrong}`)?.focus();
    const changes = changedDetails(saved, typed);
    if (Object.keys(changes).length) {
      setSaving(true);
      setRefused("");
      try {
        toast.success(await onSave(changes));
      } catch (failure) {
        return setRefused(errorMessage(failure, "Unable to save your details"));
      } finally {
        setSaving(false);
      }
    }
    open(false);
    editButton.current?.focus();
  };

  const input = (name: Detail) => {
    const common = { id: `${id}-${name}`, disabled: saving, "aria-invalid": !!errors[name] || undefined, "aria-describedby": errors[name] ? `${id}-${name}-error` : undefined };
    if (name === "region") return (
      <select {...common} className={inputClass} value={typed!.region} onChange={(event) => change(name, event.target.value)}>
        {ghanaRegions.map((region) => <option key={region}>{region}</option>)}
      </select>
    );
    return <input {...common} {...INPUTS[name]} className={inputClass} value={typed![name]} onChange={(event) => change(name, event.target.value)} />;
  };

  return (
    <section className={styles.card} aria-labelledby={`${id}-title`}>
      <header>
        <Icon aria-hidden="true" />
        <div><h2 id={`${id}-title`}>{title}</h2><p>{text}</p></div>
        <button ref={editButton} type="button" className={styles.quietButton} disabled={saving} onClick={() => open(!typed)} aria-label={`${typed ? "Cancel changing" : "Edit"} ${title.toLowerCase()}`}>
          {typed ? "Cancel" : <><Pencil aria-hidden="true" />Edit</>}
        </button>
      </header>
      {!typed ? (
        <dl className={styles.details}>
          {fields.map((name) => <div key={name} data-wide={name === "address" || undefined}><dt>{LABELS[name].replace(" (optional)", "")}</dt><dd>{shown(name, saved[name]) || "Not given"}</dd></div>)}
        </dl>
      ) : (
        <form onSubmit={save} noValidate className={styles.form}>
          {fields.map((name) => name === "availability" ? (
            <fieldset key={name} disabled={saving} className={styles.choices}>
              <legend>{LABELS[name]}</legend>
              {(Object.keys(AVAILABILITY_LABEL) as Availability[]).map((option) => (
                <label key={option}>
                  <input type="radio" name={`${id}-${name}`} checked={typed.availability === option} onChange={() => change(name, option)} />{AVAILABILITY_LABEL[option]}
                </label>
              ))}
            </fieldset>
          ) : (
            <div key={name} data-wide={name === "address" || undefined}>
              <label htmlFor={`${id}-${name}`}>{LABELS[name]}</label>
              {input(name)}
              {errors[name] && <p id={`${id}-${name}-error`} className={styles.error}>{errors[name]}</p>}
            </div>
          ))}
          {refused && <p role="alert" className={styles.refused}>{refused}</p>}
          <button type="submit" disabled={saving} className={styles.save}>{saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}{saving ? "Saving…" : "Save"}</button>
        </form>
      )}
    </section>
  );
}
