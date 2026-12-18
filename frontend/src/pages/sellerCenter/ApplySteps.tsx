/**
 * The steps of the guided seller application (Seller Center Phase B). Module: seller onboarding.
 * Used only by pages/sellerCenter/SellerApply.tsx, which owns the form values and moves between steps.
 *
 * Components (not reusable outside the application):
 *   - BusinessStep: business name, shop address (with the availability answer from the parent), category (store
 *     categories as suggestions), description, phone, WhatsApp, registration number, and the logo upload
 *     (POST /api/vendors/application/logo, with its own uploading and error state).
 *   - LocationStep: region (the 16 regions of Ghana), city, address, GhanaPost digital address, pickup directions.
 *   - VerificationStep: the optional Ghana Card and business registration certificate, with what they are for, who
 *     sees them and how they are stored; uploads and removals (POST/DELETE /api/vendors/application/documents)
 *     report back through onDocuments. Each card has its own busy and error state.
 *   - ReviewStep: everything entered, with Edit buttons back to each step, and the seller terms checkbox.
 * Every field has a visible label, its hint and error tied to it (aria-describedby), and aria-invalid when wrong.
 * Security: none here. Files are checked again by the server, and documents never come back with a link.
 */
import { useId, useState, type ChangeEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CheckIcon, FileTextIcon, ImageIcon, LockIcon, PencilIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { errorMessage } from "../../components/toast/toast";
import { sellerApplicationApi, type ApplicationDocument } from "../../frontApisRoute/sellerApplication";
import {
  DOCUMENT_MAX_BYTES, LOGO_MAX_BYTES, fileSize, ghanaRegions, limits,
  type ApplicationData, type ApplicationField, type DocumentKind, type FieldErrors,
} from "../../utils/sellerApplicationForm";

export interface StepProps {
  data: ApplicationData;
  errors: FieldErrors;
  onChange: (field: ApplicationField, value: string) => void;
}
type ControlProps = { id: string; name: string; "aria-invalid": boolean; "aria-describedby"?: string };

/** A labelled field with an optional hint and error; children render the control with the given props. */
function Field({ name, label, hint, error, optional, children }: {
  name: ApplicationField; label: string; hint?: ReactNode; error?: string; optional?: boolean;
  children: (props: ControlProps) => ReactNode;
}) {
  const id = `sa-${name}`;
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="sc-field">
      <label className="sc-label" htmlFor={id}>
        {label} {optional && <span className="sc-optional">Optional</span>}
      </label>
      {hint && <p className="sc-hint" id={`${id}-hint`}>{hint}</p>}
      {children({ id, name, "aria-invalid": Boolean(error), "aria-describedby": describedBy })}
      {error && <p className="sc-error" id={`${id}-error`}>{error}</p>}
    </div>
  );
}

/** A text input bound to one application field. */
function TextField({ data, errors, onChange, name, label, hint, optional, type = "text", ...input }: StepProps & {
  name: ApplicationField; label: string; hint?: ReactNode; optional?: boolean; type?: string;
  autoComplete?: string; inputMode?: "text" | "tel"; placeholder?: string; list?: string;
}) {
  return (
    <Field name={name} label={label} hint={hint} error={errors[name]} optional={optional}>
      {(control) => (
        <input {...control} {...input} type={type} className="sc-input" value={data[name]} maxLength={limits[name]}
          onChange={(event) => onChange(name, event.target.value)} />
      )}
    </Field>
  );
}

export type SlugStatus = { state: "idle" | "checking" | "available" | "unavailable" | "error"; message?: string };

/** Step 2: what the business is and how to reach it. */
export function BusinessStep({ slugStatus, onSlugChange, categories, ...props }: StepProps & {
  slugStatus: SlugStatus; onSlugChange: (value: string) => void; categories: string[];
}) {
  const { data, errors, onChange } = props;
  const listId = useId();
  return (
    <div className="sc-fields">
      <TextField {...props} name="businessName" label="Business name" autoComplete="organization"
        hint="As customers know you. After approval, contact GreenFarm to change it." />
      <Field name="slug" label="Shop address" error={errors.slug}
        hint={<>Your shop's link on GreenFarm: <span className="sc-mono">{window.location.host}/vendors/{data.slug || "your-shop"}</span>. Lowercase letters, numbers and hyphens.</>}>
        {(control) => (
          <>
            <input {...control} className="sc-input" value={data.slug} maxLength={limits.slug} autoCapitalize="none" spellCheck={false}
              onChange={(event) => onSlugChange(event.target.value)} />
            {!errors.slug && slugStatus.state !== "idle" && (
              <p className={`sc-slug sc-slug-${slugStatus.state}`} role="status">
                {slugStatus.state === "checking" ? "Checking…" : slugStatus.state === "available" ? <><CheckIcon aria-hidden="true" /> Available</> : slugStatus.message}
              </p>
            )}
          </>
        )}
      </Field>
      <TextField {...props} name="businessCategory" label="What do you mainly sell?" list={listId}
        hint="Pick a store category or describe it in a few words, e.g. Vegetables or Fresh fish." />
      <datalist id={listId}>{categories.map((name) => <option key={name} value={name} />)}</datalist>
      <Field name="description" label="About your business" error={errors.description}
        hint="Shown on your shop page. What you sell, where it comes from, what makes it good.">
        {(control) => (
          <>
            <textarea {...control} className="sc-input sc-textarea" rows={4} value={data.description} maxLength={limits.description}
              onChange={(event) => onChange("description", event.target.value)} />
            <p className="sc-counter" aria-hidden="true">{data.description.trim().length} / {limits.description}</p>
          </>
        )}
      </Field>
      <div className="sc-field-grid">
        <TextField {...props} name="businessPhone" label="Business phone" type="tel" inputMode="tel" autoComplete="tel"
          hint="GreenFarm and your customers' riders call this number." />
        <TextField {...props} name="whatsapp" label="WhatsApp number" type="tel" inputMode="tel" optional
          hint="If you take orders or questions on WhatsApp." />
      </div>
      <TextField {...props} name="registrationNumber" label="Business registration number" optional
        hint="From the Office of the Registrar of Companies, if your business is registered." />
      <LogoField {...props} />
    </div>
  );
}

/** The optional logo: uploaded as soon as it is chosen; the field keeps its hosted address. */
function LogoField({ data, errors, onChange }: StepProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setError("Choose a JPG, PNG or WebP picture");
    if (file.size > LOGO_MAX_BYTES) return setError("The logo must be 2 MB or smaller");
    setBusy(true);
    setError("");
    try {
      const { url } = await sellerApplicationApi.uploadLogo(file);
      onChange("logo", url);
    } catch (failure) {
      setError(errorMessage(failure, "The logo could not be uploaded. Please try again."));
    } finally { setBusy(false); }
  }
  const message = error || errors.logo;
  return (
    <div className="sc-field">
      <p className="sc-label" id="sa-logo-label">Logo <span className="sc-optional">Optional</span></p>
      <div className="sc-logo">
        <div className="sc-logo-preview">
          {data.logo ? <img src={data.logo} alt="Your logo" /> : <ImageIcon aria-hidden="true" />}
        </div>
        <div className="sc-logo-actions">
          <label className={`sc-button sc-button-ghost sc-button-small${busy ? " is-busy" : ""}`}>
            <UploadIcon aria-hidden="true" /> {busy ? "Uploading…" : data.logo ? "Change logo" : "Upload logo"}
            <input type="file" className="sc-file-input" accept="image/jpeg,image/png,image/webp" disabled={busy}
              aria-labelledby="sa-logo-label" aria-describedby={`sa-logo-hint${message ? " sa-logo-error" : ""}`} onChange={choose} />
          </label>
          {data.logo && !busy && (
            <button type="button" className="sc-link-button" onClick={() => onChange("logo", "")}>Remove</button>
          )}
        </div>
      </div>
      <p className="sc-hint" id="sa-logo-hint">A square JPG, PNG or WebP, up to 2 MB. You can also add it later.</p>
      {message && <p className="sc-error" id="sa-logo-error" role="alert">{message}</p>}
    </div>
  );
}

/** Step 3: where the business is and where orders are collected. */
export function LocationStep(props: StepProps) {
  const { data, errors, onChange } = props;
  return (
    <div className="sc-fields">
      <div className="sc-field-grid">
        <Field name="region" label="Region" error={errors.region}>
          {(control) => (
            <select {...control} className="sc-input" value={data.region} onChange={(event) => onChange("region", event.target.value)}>
              <option value="">Choose a region</option>
              {ghanaRegions.map((region) => <option key={region} value={region}>{region}</option>)}
            </select>
          )}
        </Field>
        <TextField {...props} name="city" label="City or town" autoComplete="address-level2" />
      </div>
      <TextField {...props} name="address" label="Business address" autoComplete="street-address"
        hint="Street, area or landmark. Kept private: shoppers only see your city and region." />
      <TextField {...props} name="digitalAddress" label="GhanaPost digital address" optional placeholder="GA-123-4567"
        hint="From the GhanaPost GPS app. It helps riders find you." />
      <Field name="pickupNotes" label="Pickup directions" optional error={errors.pickupNotes}
        hint="Anything a GreenFarm rider should know when collecting orders, e.g. opening hours or which gate to use.">
        {(control) => (
          <textarea {...control} className="sc-input sc-textarea" rows={3} value={data.pickupNotes} maxLength={limits.pickupNotes}
            onChange={(event) => onChange("pickupNotes", event.target.value)} />
        )}
      </Field>
    </div>
  );
}

const documentTypes: { kind: DocumentKind; title: string; text: string }[] = [
  { kind: "ghana-card", title: "Ghana Card", text: "The front of the business owner's Ghana Card (National ID)." },
  { kind: "business-certificate", title: "Business registration certificate", text: "Your certificate from the Office of the Registrar of Companies, if the business is registered." },
];

/** Step 4: the optional verification documents. */
export function VerificationStep({ documents, onDocuments }: {
  documents: ApplicationDocument[];
  onDocuments: (update: (documents: ApplicationDocument[]) => ApplicationDocument[]) => void;
}) {
  return (
    <div className="sc-fields">
      <div className="sc-notice">
        <LockIcon aria-hidden="true" />
        <div>
          <p><strong>Optional, and kept private.</strong> Adding a document helps GreenFarm confirm who you are and can speed
            up your review. You can apply without one.</p>
          <p>Files are stored privately and only GreenFarm's seller review team can open them. They are never shown on your
            shop or to shoppers.</p>
        </div>
      </div>
      {documentTypes.map((type) => (
        <DocumentCard key={type.kind} {...type} document={documents.find((item) => item.kind === type.kind)}
          onUploaded={(document) => onDocuments((list) => [...list.filter((item) => item.kind !== document.kind), document])}
          onRemoved={() => onDocuments((list) => list.filter((item) => item.kind !== type.kind))} />
      ))}
    </div>
  );
}

function DocumentCard({ kind, title, text, document, onUploaded, onRemoved }: {
  kind: DocumentKind; title: string; text: string; document?: ApplicationDocument;
  onUploaded: (document: ApplicationDocument) => void; onRemoved: () => void;
}) {
  const [busy, setBusy] = useState<"" | "upload" | "remove">("");
  const [error, setError] = useState("");
  const inputId = `sa-document-${kind}`;
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) return setError("Choose a PDF, JPG or PNG file");
    if (file.size > DOCUMENT_MAX_BYTES) return setError("The file must be 4 MB or smaller");
    setBusy("upload");
    setError("");
    try { onUploaded((await sellerApplicationApi.uploadDocument(kind, file)).document); }
    catch (failure) { setError(errorMessage(failure, "The file could not be uploaded. Please try again.")); }
    finally { setBusy(""); }
  }
  async function remove() {
    setBusy("remove");
    setError("");
    try { await sellerApplicationApi.removeDocument(kind); onRemoved(); }
    catch (failure) { setError(errorMessage(failure, "The file could not be removed. Please try again.")); }
    finally { setBusy(""); }
  }
  return (
    <section className="sc-doc" aria-labelledby={`${inputId}-title`}>
      <span className="sc-card-icon"><FileTextIcon aria-hidden="true" /></span>
      <div className="sc-doc-body">
        <h3 id={`${inputId}-title`}>{title} <span className="sc-optional">Optional</span></h3>
        <p className="sc-hint" id={`${inputId}-hint`}>{text} PDF, JPG or PNG, up to 4 MB.</p>
        {document && (
          <p className="sc-doc-file"><CheckIcon aria-hidden="true" /> <span>{document.name || `${title}.${document.format}`}</span> · {fileSize(document.bytes)}</p>
        )}
        {error && <p className="sc-error" role="alert">{error}</p>}
      </div>
      <div className="sc-doc-actions">
        <label className={`sc-button sc-button-ghost sc-button-small${busy ? " is-busy" : ""}`}>
          <UploadIcon aria-hidden="true" /> {busy === "upload" ? "Uploading…" : document ? "Replace" : "Upload"}
          <input id={inputId} type="file" className="sc-file-input" accept="application/pdf,image/jpeg,image/png" disabled={Boolean(busy)}
            aria-labelledby={`${inputId}-title`} aria-describedby={`${inputId}-hint`} onChange={choose} />
        </label>
        {document && (
          <button type="button" className="sc-link-button" disabled={Boolean(busy)} onClick={remove}
            aria-label={`Remove ${title}`}>
            <Trash2Icon aria-hidden="true" /> {busy === "remove" ? "Removing…" : "Remove"}
          </button>
        )}
      </div>
    </section>
  );
}

/** Step 5: everything entered, with a way back to each step, and the seller terms. */
export function ReviewStep({ data, documents, accepted, onAccept, onEdit, termsError }: {
  data: ApplicationData; documents: ApplicationDocument[]; accepted: boolean; termsError?: string;
  onAccept: (accepted: boolean) => void; onEdit: (step: number) => void;
}) {
  const row = (label: string, value: ReactNode) => (
    <div className="sc-review-row"><dt>{label}</dt><dd>{value || <span className="sc-muted">Not added</span>}</dd></div>
  );
  const section = (title: string, step: number, rows: ReactNode) => (
    <section className="sc-review" aria-labelledby={`sa-review-${step}`}>
      <div className="sc-review-head">
        <h3 id={`sa-review-${step}`}>{title}</h3>
        <button type="button" className="sc-link-button" onClick={() => onEdit(step)} aria-label={`Edit ${title.toLowerCase()}`}>
          <PencilIcon aria-hidden="true" /> Edit
        </button>
      </div>
      <dl>{rows}</dl>
    </section>
  );
  return (
    <div className="sc-fields">
      {section("Business", 2, <>
        {row("Business name", data.businessName)}
        {row("Shop address", data.slug)}
        {row("Category", data.businessCategory)}
        {row("About", data.description)}
        {row("Business phone", data.businessPhone)}
        {row("WhatsApp", data.whatsapp)}
        {row("Registration number", data.registrationNumber)}
        {row("Logo", data.logo && <img className="sc-review-logo" src={data.logo} alt="Your logo" />)}
      </>)}
      {section("Location", 3, <>
        {row("Region", data.region)}
        {row("City or town", data.city)}
        {row("Business address", data.address)}
        {row("Digital address", data.digitalAddress.toUpperCase())}
        {row("Pickup directions", data.pickupNotes)}
      </>)}
      {section("Verification", 4, <>
        {documentTypes.map((type) => {
          const document = documents.find((item) => item.kind === type.kind);
          return <div key={type.kind}>{row(type.title, document && `${document.name || "Uploaded"} (${fileSize(document.bytes)})`)}</div>;
        })}
      </>)}
      <div className={`sc-terms${termsError ? " has-error" : ""}`}>
        <input id="sa-terms" type="checkbox" checked={accepted} onChange={(event) => onAccept(event.target.checked)}
          aria-invalid={Boolean(termsError)} aria-describedby={termsError ? "sa-terms-error" : undefined} />
        <label htmlFor="sa-terms">
          I have read and agree to the <Link to="/sell/terms" target="_blank" rel="noopener">GreenFarm seller terms</Link>,
          and the details I gave are true.
        </label>
      </div>
      {termsError && <p className="sc-error" id="sa-terms-error">{termsError}</p>}
    </div>
  );
}
