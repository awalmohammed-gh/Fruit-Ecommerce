/**
 * The three steps of the brand request page: where, which days, and the picture with the business's details.
 * Module: promoteBrand. Used by PromoteBrand.tsx, which holds the answers. Each step only shows boxes and reports
 * changes; form.ts says what is wrong with them.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ImagePlusIcon, Trash2Icon } from "lucide-react";
import { BRAND_PLACES, WIDE_PICTURE, type BrandOptions, type BrandPlace } from "../../frontApisRoute/brands";
import { useUploadRule } from "../../hooks/useUploadRule";
import { cedis, dayFromNow, endOf, moment, startOf } from "../../utils/brandTimes";
import { acceptOf, limitLabel, uploadProblem } from "../../utils/uploadRules";
import type { Answers, Key, Problems } from "./form";
import styles from "./PromoteBrand.module.css";

export interface StepProps { form: Answers; problems: Problems; busy: boolean; options: BrandOptions | null; change: (key: Key, value: string) => void }

interface FieldProps { name: Key; label: string; optional?: boolean; hint?: string; problem?: string | undefined; children: (props: { id: string; name: string; className: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }
/** A label, its box, and the hint or the problem under it. */
function Field({ name, label, optional, hint, problem, children }: FieldProps) {
  const id = `brand-${name}`, note = problem ?? hint;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}{optional && <span className={styles.optional}> (optional)</span>}</label>
      {children({ id, name, className: styles.box!, ...(problem && { "aria-invalid": true as const }), ...(note && { "aria-describedby": `${id}-note` }) })}
      {note && <p id={`${id}-note`} className={problem ? styles.problem : styles.hint}>{note}</p>}
    </div>
  );
}

/** A tiny page with the place filled in, so nobody has to imagine it. */
function PlaceSketch({ place }: { place: BrandPlace }) {
  const rows = place === "home-banner" ? [["on", 6, 16], ["", 26, 8], ["", 38, 8]] as const : place === "home-row" ? [["", 6, 12], ["on", 22, 12], ["", 38, 8]] as const : [["", 6, 5], ["on", 15, 11], ["", 30, 16]] as const;
  return (
    <svg className={styles.sketch} viewBox="0 0 68 52" aria-hidden="true">
      <rect x="1" y="1" width="66" height="50" rx="7" className={styles.sketchPage} />
      {rows.map(([on, y, height]) => <rect key={y} x="7" y={y} width="54" height={height} rx="2.5" className={on ? styles.sketchOn : styles.sketchOff} />)}
    </svg>
  );
}

export function PlaceStep({ form, problems, busy, options, change }: StepProps) {
  const choice = (value: BrandPlace | "unsure", title: string, detail: string, price: ReactNode, art: ReactNode) => (
    <label key={value} className={`${styles.place} ${form.place === value ? styles.chosen : ""}`}>
      <input type="radio" name="place" id={`brand-place-${value}`} value={value} checked={form.place === value} disabled={busy} onChange={() => change("place", value)} aria-describedby={problems.place ? "brand-place-note" : undefined} />
      {art}
      <span className={styles.placeText}><strong>{title}</strong><span>{detail}</span></span>
      <span className={styles.price}>{price}</span>
    </label>
  );
  return (
    <>
      <fieldset className={styles.places} id="brand-place" tabIndex={-1}>
        <legend className={styles.srOnly}>Where do you want it?</legend>
        {BRAND_PLACES.map(({ value, label, hint }) => {
          const dayPrice = options?.places.find((entry) => entry.place === value)?.dayPrice;
          return choice(value, label, hint, dayPrice ? <><strong>{cedis(dayPrice)}</strong> a day</> : options ? "We send you the price" : "", <PlaceSketch place={value} />);
        })}
        {choice("unsure", "Not sure, choose for me", "Tell us your budget and we find the best place for it.", "Your budget", <span className={`${styles.sketch} ${styles.question}`} aria-hidden="true">?</span>)}
      </fieldset>
      {problems.place && <p id="brand-place-note" className={styles.problem} role="alert">{problems.place}</p>}
      {form.place === "unsure" && (
        <Field name="budget" label="Your budget" problem={problems.budget} hint="For all the days together.">
          {(props) => <input {...props} value={form.budget} disabled={busy} maxLength={60} placeholder="About GH₵1,000" onChange={(event) => change("budget", event.target.value)} />}
        </Field>
      )}
    </>
  );
}

const USUAL_DAYS = ["3", "7", "14", "30"];
export function DaysStep({ form, problems, busy, options, change }: StepProps) {
  const [own, setOwn] = useState(!USUAL_DAYS.includes(form.days));
  const start = startOf(form.day, form.time), end = endOf(start, Number(form.days));
  return (
    <>
      <fieldset className={styles.group} disabled={busy}>
        <legend>How many days?</legend>
        <div className={styles.chips}>
          {USUAL_DAYS.map((days) => (
            <label key={days} className={`${styles.chip} ${!own && form.days === days ? styles.chosen : ""}`}>
              <input type="radio" name="days" checked={!own && form.days === days} onChange={() => { setOwn(false); change("days", days); }} />{days} days
            </label>
          ))}
          <label className={`${styles.chip} ${own ? styles.chosen : ""}`}><input type="radio" name="days" checked={own} onChange={() => { setOwn(true); change("days", ""); }} />Other</label>
        </div>
      </fieldset>
      {own && (
        <Field name="days" label="Number of days" problem={problems.days}>
          {(props) => <input {...props} className={`${styles.box} ${styles.short}`} value={form.days} disabled={busy} inputMode="numeric" maxLength={3} autoFocus onChange={(event) => change("days", event.target.value.replace(/\D/g, ""))} />}
        </Field>
      )}
      <div className={styles.pair}>
        <Field name="day" label="Starts on" problem={problems.day}>
          {(props) => <input {...props} type="date" value={form.day} disabled={busy} min={dayFromNow(options?.leadDays ?? 2)} max={dayFromNow(options?.aheadDays ?? 365)} onChange={(event) => change("day", event.target.value)} />}
        </Field>
        <Field name="time" label="At" problem={problems.time} hint="Ghana time">
          {(props) => <input {...props} type="time" value={form.time} disabled={busy} onChange={(event) => change("time", event.target.value)} />}
        </Field>
      </div>
      <p className={styles.ends} aria-live="polite">{end ? <>It ends by itself on <strong>{moment(end)}</strong>.</> : "Choose a start and you see here when it ends."}</p>
    </>
  );
}

/** One picture or GIF, chosen here and sent with the request. It is only checked for type and size here. */
function PictureField({ file, busy, onChange }: { file: File | null; busy: boolean; onChange: (file: File | null) => void }) {
  const rule = useUploadRule("brand-picture");
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const preview = useMemo(() => file ? URL.createObjectURL(file) : "", [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const choose = (next: File | undefined) => {
    if (!next) return;
    const wrong = uploadProblem(next, rule);
    setProblem(wrong);
    if (!wrong) onChange(next);
  };
  return (
    <div className={styles.field} role="group" aria-labelledby="brand-picture-label">
      <span id="brand-picture-label" className={styles.label}>Your picture or GIF<span className={styles.optional}> (optional)</span></span>
      <input ref={input} type="file" accept={acceptOf(rule)} hidden onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ""; }} />
      {file ? (
        <div className={styles.picture}>
          <img src={preview} alt="The picture you chose" />
          <div className={styles.pictureRow}>
            <span className={styles.fileName}>{file.name}</span>
            <button type="button" className={styles.quiet} disabled={busy} onClick={() => input.current?.click()}>Change</button>
            <button type="button" className={styles.quiet} disabled={busy} onClick={() => { onChange(null); setProblem(""); }}><Trash2Icon aria-hidden="true" />Remove</button>
          </div>
        </div>
      ) : (
        <button type="button" className={styles.drop} disabled={busy} aria-describedby="brand-picture-note" onClick={() => input.current?.click()}
          onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); choose(event.dataTransfer.files[0]); }}>
          <ImagePlusIcon aria-hidden="true" /><span><strong>Choose a picture or GIF</strong>{limitLabel(rule)}</span>
        </button>
      )}
      <p id="brand-picture-note" className={problem ? styles.problem : styles.hint} role={problem ? "alert" : undefined}>
        {problem || `A wide picture works best, about ${WIDE_PICTURE.width} × ${WIDE_PICTURE.height}. You can also send it later.`}
      </p>
    </div>
  );
}

export function DetailsStep({ form, problems, busy, change, file, onFile }: StepProps & { file: File | null; onFile: (file: File | null) => void }) {
  const text = (key: Key) => ({ value: form[key], disabled: busy, onChange: (event: { target: { value: string } }) => change(key, event.target.value) });
  return (
    <>
      <PictureField file={file} busy={busy} onChange={onFile} />
      <Field name="message" label="What do you want to promote?" problem={problems.message}>{(props) => <textarea {...props} {...text("message")} rows={3} maxLength={1500} placeholder="Our new cooking oil, two litres for less" />}</Field>
      <div className={styles.pair}>
        <Field name="company" label="Company or brand" problem={problems.company}>{(props) => <input {...props} {...text("company")} maxLength={100} autoComplete="organization" />}</Field>
        <Field name="contactName" label="Your name" problem={problems.contactName}>{(props) => <input {...props} {...text("contactName")} maxLength={80} autoComplete="name" />}</Field>
        <Field name="phone" label="Phone" problem={problems.phone}>{(props) => <input {...props} {...text("phone")} type="tel" maxLength={25} autoComplete="tel" placeholder="024 123 4567" />}</Field>
        <Field name="email" label="Email" problem={problems.email}>{(props) => <input {...props} {...text("email")} type="email" maxLength={254} autoComplete="email" placeholder="you@company.com" />}</Field>
      </div>
      <Field name="website" label="Website" optional hint="Shoppers who tap your picture go here.">{(props) => <input {...props} {...text("website")} inputMode="url" maxLength={290} autoComplete="url" placeholder="yourcompany.com" />}</Field>
      {/* Off the screen, out of the Tab order and hidden from screen readers: only programs fill it in. */}
      <div aria-hidden="true" className={styles.away}><label>Fax<input tabIndex={-1} autoComplete="off" value={form.fax} onChange={(event) => change("fax", event.target.value)} /></label></div>
    </>
  );
}
