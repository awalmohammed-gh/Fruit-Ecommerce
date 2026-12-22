/**
 * The three steps of the brand request page: the package, the picture, and the start with the business's details.
 * Module: promoteBrand. Used by PromoteBrand.tsx, which holds the answers. Each step only shows boxes and reports
 * changes; form.ts says what is wrong with them.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ImagePlusIcon, Trash2Icon } from "lucide-react";
import BrandPicture from "../../components/brands/BrandPicture";
import { BRAND_PLACES, PHONE_PICTURE, placeName, WIDE_PICTURE, type BrandOptions, type BrandPlace } from "../../frontApisRoute/brands";
import { useUploadRule } from "../../hooks/useUploadRule";
import { cedis, dayFromNow, endOf, moment, startOf } from "../../utils/brandTimes";
import { acceptOf, limitLabel, uploadProblem } from "../../utils/uploadRules";
import { packageOf, type Answers, type Key, type Pictures, type Problems } from "./form";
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

/** A tiny page with the package's places filled in, so nobody has to imagine them. */
function PlaceSketch({ places }: { places: BrandPlace[] }) {
  const on = (place: BrandPlace) => places.includes(place) ? styles.sketchOn : styles.sketchOff;
  const home = places.some((place) => place !== "category");
  return (
    <svg className={styles.sketch} viewBox="0 0 68 52" aria-hidden="true">
      <rect x="1" y="1" width="66" height="50" rx="7" className={styles.sketchPage} />
      {home ? <><rect x="7" y="6" width="54" height="15" rx="2.5" className={on("home-banner")} /><rect x="7" y="24" width="54" height="5" rx="2.5" className={styles.sketchOff} /><rect x="7" y="32" width="54" height="8" rx="2.5" className={on("home-row")} /><rect x="7" y="43" width="54" height="4" rx="2" className={styles.sketchOff} /></>
        : <>{[7, 26, 45].map((x) => <rect key={x} x={x} y="6" width="16" height="12" rx="2.5" className={styles.sketchOff} />)}<rect x="7" y="22" width="54" height="10" rx="2.5" className={on("category")} />{[7, 26, 45].map((x) => <rect key={x} x={x} y="36" width="16" height="11" rx="2.5" className={styles.sketchOff} />)}</>}
    </svg>
  );
}

export function PackageStep({ form, problems, busy, options, change }: StepProps) {
  const choice = (value: Answers["package"], title: string, detail: string, price: ReactNode, art: ReactNode) => (
    <label key={value} className={`${styles.place} ${form.package === value ? styles.chosen : ""}`}>
      <input type="radio" name="package" value={value} checked={form.package === value} disabled={busy} onChange={() => change("package", value)} aria-describedby={problems.package ? "brand-package-note" : undefined} />
      {art}
      <span className={styles.placeText}><strong>{title}</strong><span>{detail}</span></span>
      <span className={styles.price}>{price}</span>
    </label>
  );
  return (
    <>
      <fieldset className={styles.places} id="brand-package" tabIndex={-1}>
        <legend className={styles.srOnly}>Which package?</legend>
        {options?.packages.map(({ key, name, places, days, price }) => choice(key, `${name}, ${days} days`,
          places.length === BRAND_PLACES.length ? "In all three places: the home page banner, between its rows, and the category pages." : places.map((place) => places.length > 1 ? placeName(place) : BRAND_PLACES.find((entry) => entry.value === place)!.hint).join(", "),
          price ? <strong>{cedis(price)}</strong> : "We send you the price", <PlaceSketch places={places} />))}
        {choice("unsure", "Help me choose", "We look at your advert and choose the best package. You see the price before you pay.", "", <span className={`${styles.sketch} ${styles.question}`} aria-hidden="true">?</span>)}
      </fieldset>
      {problems.package && <p id="brand-package-note" className={styles.problem} role="alert">{problems.package}</p>}
    </>
  );
}

interface PictureFieldProps { id: string; label: string; hint: string; phone?: boolean; plain?: boolean; brand: string; file: File | null; busy: boolean; onChange: (file: File | null) => void }
/** One picture or GIF, shown as shoppers will see it (plain: only to work from). It is only checked for type and size here. */
function PictureField({ id, label, hint, phone, plain, brand, file, busy, onChange }: PictureFieldProps) {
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
    <div className={styles.field} role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className={styles.label}>{label}</span>
      <input ref={input} type="file" accept={acceptOf(rule)} hidden onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ""; }} />
      {file ? (
        <div className={`${styles.picture} ${phone ? styles.phone : ""}`}>
          {plain ? <img src={preview} alt="The picture you chose" /> : <BrandPicture src={preview} alt="Your advert as shoppers will see it" brand={brand} phone={!!phone} />}
          <div className={styles.pictureRow}>
            <span className={styles.fileName}>{file.name}</span>
            <button type="button" className={styles.quiet} disabled={busy} onClick={() => input.current?.click()}>Change</button>
            <button type="button" className={styles.quiet} disabled={busy} onClick={() => { onChange(null); setProblem(""); }}><Trash2Icon aria-hidden="true" />Remove</button>
          </div>
        </div>
      ) : (
        <button type="button" id={id} className={styles.drop} disabled={busy} aria-describedby={`${id}-note`} onClick={() => input.current?.click()}
          onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); choose(event.dataTransfer.files[0]); }}>
          <ImagePlusIcon aria-hidden="true" /><span><strong>Choose a picture or GIF</strong>{limitLabel(rule)}</span>
        </button>
      )}
      <p id={`${id}-note`} className={problem ? styles.problem : styles.hint} role={problem ? "alert" : undefined}>{problem || hint}</p>
    </div>
  );
}

const size = ({ width, height }: { width: number; height: number }) => `${width} × ${height}`;
export function PictureStep({ form, problems, busy, options, change, pictures, onPictures }: StepProps & { pictures: Pictures; onPictures: (pictures: Partial<Pictures>) => void }) {
  const design = form.design === "yes", shared = { busy, brand: form.company.trim() || "Your brand" };
  const who = (value: Answers["design"], title: string, detail: string) => (
    <label className={`${styles.place} ${styles.who} ${form.design === value ? styles.chosen : ""}`}>
      <input type="radio" name="design" checked={form.design === value} disabled={busy} onChange={() => change("design", value)} />
      <span className={styles.placeText}><strong>{title}</strong><span>{detail}</span></span>
    </label>
  );
  return (
    <>
      <fieldset className={styles.places}>
        <legend className={styles.srOnly}>Who makes the picture?</legend>
        {who("no", "I have my picture", "It is shown just as you send it.")}
        {who("yes", "GreenFarm should design it for me", options?.designFee ? `We make it for ${cedis(options.designFee)} more.` : "We send you the price for this.")}
      </fieldset>
      {design ? (
        <PictureField {...shared} plain id="brand-picture" label="Your logo or a product photo (optional)" hint="We use it to design your advert." file={pictures.wide} onChange={(wide) => onPictures({ wide, phone: null })} />
      ) : <>
        <PictureField {...shared} id="brand-picture" label="For computers and tablets" hint={`A wide picture, about ${size(WIDE_PICTURE)}.`} file={pictures.wide} onChange={(wide) => onPictures({ wide })} />
        <PictureField {...shared} phone id="brand-phone-picture" label="For phones" hint={`About ${size(PHONE_PICTURE)}. If you have only one picture, we fit it to both without cutting it.`} file={pictures.phone} onChange={(phone) => onPictures({ phone })} />
      </>}
      {problems.picture && <p className={styles.problem} role="alert">{problems.picture}</p>}
      <Field name="message" label="What do you want to promote?" problem={problems.message}>{(props) => <textarea {...props} value={form.message} disabled={busy} rows={3} maxLength={1500} placeholder="Our new cooking oil, two litres for less" onChange={(event) => change("message", event.target.value)} />}</Field>
      <Field name="website" label="Your website or page" optional hint="Shoppers who tap your advert go here. It can be Facebook, Instagram or WhatsApp too.">{(props) => <input {...props} value={form.website} disabled={busy} inputMode="url" maxLength={290} autoComplete="url" placeholder="yourcompany.com" onChange={(event) => change("website", event.target.value)} />}</Field>
    </>
  );
}

export function DetailsStep({ form, problems, busy, options, change }: StepProps) {
  const text = (key: Key) => ({ value: form[key], disabled: busy, onChange: (event: { target: { value: string } }) => change(key, event.target.value) });
  const pack = packageOf(form, options), end = pack && endOf(startOf(form.day, form.time), pack.days);
  return (
    <>
      <div className={styles.pair}>
        <Field name="day" label="Starts on" problem={problems.day}>
          {(props) => <input {...props} {...text("day")} type="date" min={dayFromNow(options?.leadDays ?? 2)} max={dayFromNow(options?.aheadDays ?? 365)} />}
        </Field>
        <Field name="time" label="At" problem={problems.time} hint="Ghana time">{(props) => <input {...props} {...text("time")} type="time" />}</Field>
      </div>
      {pack && <p className={styles.ends} aria-live="polite">{end ? <>It ends by itself on <strong>{moment(end)}</strong>.</> : "Choose a start and you see here when it ends."}</p>}
      <div className={styles.pair}>
        <Field name="company" label="Company or brand" problem={problems.company}>{(props) => <input {...props} {...text("company")} maxLength={100} autoComplete="organization" />}</Field>
        <Field name="contactName" label="Your name" problem={problems.contactName}>{(props) => <input {...props} {...text("contactName")} maxLength={80} autoComplete="name" />}</Field>
        <Field name="phone" label="Phone" problem={problems.phone}>{(props) => <input {...props} {...text("phone")} type="tel" maxLength={25} autoComplete="tel" placeholder="024 123 4567" />}</Field>
        <Field name="email" label="Email" hint="We send your private payment link here." problem={problems.email}>{(props) => <input {...props} {...text("email")} type="email" maxLength={254} autoComplete="email" placeholder="you@company.com" />}</Field>
      </div>
      {/* Off the screen, out of the Tab order and hidden from screen readers: only programs fill it in. */}
      <div aria-hidden="true" className={styles.away}><label>Fax<input tabIndex={-1} autoComplete="off" value={form.fax} onChange={(event) => change("fax", event.target.value)} /></label></div>
    </>
  );
}
