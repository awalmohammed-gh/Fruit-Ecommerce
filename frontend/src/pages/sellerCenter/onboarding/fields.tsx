/**
 * Form controls of the seller onboarding steps (seller onboarding redesign). Module: seller onboarding.
 * Used by ./steps.tsx and ./finalSteps.tsx (the steps of pages/sellerCenter/SellerApply.tsx).
 *
 * Components:
 *   - Field: a label, an "Optional" tag, a hint and an error, tied to the control through id / aria-describedby;
 *     children render the control with those props.
 *   - TextInput, TextArea (with a character counter), SelectInput: Field plus the control.
 *   - ChoiceCards: a radio group shown as cards (business type, where the business operates from).
 *   - ImageUpload: the logo or cover picture. Checks type and size before sending (utils/uploadRules.ts), shows upload
 *     progress and then "Checking file…" until the server answers, a preview (the cover with GreenFarm's default
 *     banner when there is none), replace and remove.
 *   - DocumentUpload: one private verification document. Same checks and progress; a picture chosen in this visit
 *     is previewed from the browser's own copy (the server never sends documents back), a PDF shows its name. A
 *     document still waiting for the server's malware scan says so.
 * Every control has a visible label; errors are announced (role="alert") and mark the control aria-invalid.
 * Reusable: within the onboarding steps. Security: none here; the server checks every file again (type by content,
 * size) and stores documents privately.
 */
import { useEffect, useState, type ChangeEvent, type ReactNode } from "react";
import { CheckIcon, FileTextIcon, ImageIcon, RefreshCwIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { errorMessage } from "../../../components/toast/toast";
import type { ApplicationDocument } from "../../../frontApisRoute/sellerApplication";
import { useUploadRule } from "../../../hooks/useUploadRule";
import { fileSize } from "../../../utils/sellerApplicationForm";
import { acceptOf, limitLabel, uploadProblem, uploadStage } from "../../../utils/uploadRules";

export type ControlProps = { id: string; name: string; "aria-invalid": boolean; "aria-describedby"?: string };

/** A labelled field with an optional hint and error; children render the control with the given props. */
export function Field({ id, label, hint, error, optional, required, children }: {
  id: string; label: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; required?: boolean;
  children: (props: ControlProps) => ReactNode;
}) {
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="sc-field">
      <label className="sc-label" htmlFor={id}>
        {label} {optional && <span className="sc-optional">Optional</span>}
        {required && <span className="sc-visually-hidden"> (required)</span>}
      </label>
      {hint && <p className="sc-hint" id={`${id}-hint`}>{hint}</p>}
      {children({ id, name: id, "aria-invalid": Boolean(error), "aria-describedby": describedBy })}
      {error && <p className="sc-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

type InputExtras = {
  type?: string; autoComplete?: string; inputMode?: "text" | "tel" | "email" | "numeric"; placeholder?: string;
  readOnly?: boolean; autoCapitalize?: string; spellCheck?: boolean; min?: number; onBlur?: () => void;
};
/** A text input with its label, hint and error. */
export function TextInput({ id, label, hint, error, optional, value, onChange, maxLength, after, ...input }: InputExtras & {
  id: string; label: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; value: string; maxLength: number;
  onChange: (value: string) => void; after?: ReactNode;
}) {
  return (
    <Field id={id} label={label} hint={hint} error={error} optional={optional} required={!optional}>
      {(control) => (
        <>
          <input {...control} {...input} type={input.type ?? "text"} className="sc-input" value={value} maxLength={maxLength}
            onChange={(event) => onChange(event.target.value)} />
          {after}
        </>
      )}
    </Field>
  );
}

/** A textarea with a character counter. */
export function TextArea({ id, label, hint, error, optional, value, onChange, maxLength, rows = 4, minLength }: {
  id: string; label: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; value: string; maxLength: number;
  onChange: (value: string) => void; rows?: number; minLength?: number;
}) {
  const length = value.trim().length;
  return (
    <Field id={id} label={label} hint={hint} error={error} optional={optional} required={!optional}>
      {(control) => (
        <>
          <textarea {...control} className="sc-input sc-textarea" rows={rows} value={value} maxLength={maxLength}
            onChange={(event) => onChange(event.target.value)} />
          <p className="sc-counter" aria-hidden="true">
            {minLength && length < minLength ? `${minLength - length} more characters needed · ` : ""}{length} / {maxLength}
          </p>
        </>
      )}
    </Field>
  );
}

/** A select with its label, hint and error. */
export function SelectInput({ id, label, hint, error, optional, value, onChange, placeholder, options }: {
  id: string; label: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; value: string; placeholder: string;
  onChange: (value: string) => void; options: readonly { value: string; label: string }[];
}) {
  return (
    <Field id={id} label={label} hint={hint} error={error} optional={optional} required={!optional}>
      {(control) => (
        <select {...control} className="sc-input" value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">{placeholder}</option>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      )}
    </Field>
  );
}

/** A radio group shown as cards. Arrow keys move between choices (native radio behaviour). */
export function ChoiceCards({ id, legend, hint, error, value, onChange, options, columns = 2 }: {
  id: string; legend: string; hint?: ReactNode; error?: string; value: string; onChange: (value: string) => void;
  options: readonly { value: string; label: string; text?: string }[]; columns?: 2 | 3;
}) {
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <fieldset className="ob-choices" aria-describedby={describedBy} aria-invalid={Boolean(error)}>
      <legend className="sc-label">{legend}</legend>
      {hint && <p className="sc-hint" id={`${id}-hint`}>{hint}</p>}
      <div className={`ob-choice-grid ob-choice-grid-${columns}`}>
        {options.map((option, index) => (
          <label key={option.value} className={`ob-choice${value === option.value ? " is-selected" : ""}`}>
            <input type="radio" name={id} id={index === 0 ? id : undefined} value={option.value} checked={value === option.value}
              onChange={() => onChange(option.value)} />
            <span className="ob-choice-mark" aria-hidden="true">{value === option.value && <CheckIcon />}</span>
            <span className="ob-choice-body">
              <strong>{option.label}</strong>
              {option.text && <small>{option.text}</small>}
            </span>
          </label>
        ))}
      </div>
      {error && <p className="sc-error" id={`${id}-error`} role="alert">{error}</p>}
    </fieldset>
  );
}

/** Upload progress: a bar with its percentage, announced politely. */
function Progress({ percent, label }: { percent: number; label: string }) {
  return (
    <div className="ob-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span className="ob-progress-track"><span style={{ width: `${percent}%` }} /></span>
      <small>{percent < 100 ? `${percent}%` : "Checking file…"}</small>
    </div>
  );
}

/** The banner a shop page shows without a cover image of its own (same as pages/VendorStore.tsx). */
const DEFAULT_SHOP_COVER = "/content/market-hero.jpg";

/**
 * The logo or cover picture, uploaded as soon as it is chosen.
 * @param upload sends the file (with progress) and resolves once the server has stored it.
 * @param remove deletes the stored picture.
 */
export function ImageUpload({ kind, url, title, hint, upload, remove, businessName }: {
  kind: "logo" | "cover"; url: string | null; title: string; hint: ReactNode; businessName: string;
  upload: (file: File, onProgress: (percent: number) => void) => Promise<unknown>; remove: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState<"" | "upload" | "remove">("");
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const inputId = `ob-${kind}-file`;
  const rule = useUploadRule(kind === "logo" ? "vendor-logo" : "vendor-cover");

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    const problem = uploadProblem(file, rule);
    if (problem) { setError(problem); return; }
    setError("");
    setNote("");
    if (kind === "cover") setNote(await coverSizeNote(file));
    setBusy("upload");
    setPercent(0);
    try { await upload(file, setPercent); }
    catch (failure) { setError(errorMessage(failure, "The picture could not be uploaded. Please try again.")); }
    finally { setBusy(""); }
  }
  async function removePicture() {
    setBusy("remove");
    setError("");
    setNote("");
    try { await remove(); }
    catch (failure) { setError(errorMessage(failure, "The picture could not be removed. Please try again.")); }
    finally { setBusy(""); }
  }

  const describedBy = `${inputId}-hint${error ? ` ${inputId}-error` : ""}`;
  return (
    <section className={`ob-image ob-image-${kind}`} aria-labelledby={`${inputId}-title`}>
      <div className="ob-image-head">
        <h3 id={`${inputId}-title`} className="sc-label">{title} <span className="sc-optional">Optional</span></h3>
      </div>
      {kind === "cover" ? (
        <div className={`ob-cover-preview${url ? "" : " is-default"}`}>
          {url ? <img src={url} alt="Your cover image" /> : (
            <div className="ob-cover-default" aria-hidden="true">
              <img src={DEFAULT_SHOP_COVER} alt="" />
              <span>{businessName || "Your shop"}</span>
            </div>
          )}
          {!url && <p className="ob-cover-tag">Default banner</p>}
        </div>
      ) : (
        <div className="sc-logo-preview ob-logo-preview">
          {url ? <img src={url} alt="Your logo" /> : <ImageIcon aria-hidden="true" />}
        </div>
      )}
      <p className="sc-hint" id={`${inputId}-hint`}>{hint} {limitLabel(rule)}.</p>
      {busy === "upload" && <Progress percent={percent} label={`Uploading ${title.toLowerCase()}`} />}
      {note && <p className="ob-note" role="status">{note}</p>}
      {error && <p className="sc-error" id={`${inputId}-error`} role="alert">{error}</p>}
      <div className="ob-image-actions">
        <label className={`sc-button sc-button-ghost sc-button-small${busy ? " is-busy" : ""}`}>
          {url ? <RefreshCwIcon aria-hidden="true" /> : <UploadIcon aria-hidden="true" />}
          {busy === "upload" ? uploadStage(percent) : url ? "Replace" : `Upload ${kind}`}
          <input id={inputId} type="file" className="sc-file-input" accept={acceptOf(rule)} disabled={Boolean(busy)}
            aria-labelledby={`${inputId}-title`} aria-describedby={describedBy} onChange={choose} />
        </label>
        {url && (
          <button type="button" className="sc-link-button" onClick={removePicture} disabled={Boolean(busy)} aria-label={`Remove ${title.toLowerCase()}`}>
            <Trash2Icon aria-hidden="true" /> {busy === "remove" ? "Removing…" : "Remove"}
          </button>
        )}
      </div>
    </section>
  );
}

/** A friendly note when a cover picture is much smaller than the recommended 1600 × 600 (it's still accepted). */
function coverSizeNote(file: File) {
  return new Promise<string>((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image.naturalWidth < 1200 || image.naturalHeight < 400
        ? `This picture is ${image.naturalWidth} × ${image.naturalHeight} pixels, so it may look blurry on large screens. 1600 × 600 works best.`
        : "");
    };
    image.onerror = () => { URL.revokeObjectURL(url); resolve(""); };
    image.src = url;
  });
}

/**
 * One verification document: upload with progress, a preview of a picture chosen in this visit, replace and remove.
 * @param document the stored document, if any (name, size and format only).
 */
export function DocumentUpload({ id, title, text, requirement, document, error: required, upload, remove }: {
  id: string; title: string; text: string; requirement: "Required" | "Optional" | "Recommended"; document?: ApplicationDocument;
  error?: string;
  upload: (file: File, onProgress: (percent: number) => void) => Promise<unknown>; remove: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState<"" | "upload" | "remove">("");
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const rule = useUploadRule("verification-document");
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    const problem = uploadProblem(file, rule);
    if (problem) { setError(problem); return; }
    setBusy("upload");
    setPercent(0);
    setError("");
    try {
      await upload(file, setPercent);
      setPreview(file.type.startsWith("image/") ? URL.createObjectURL(file) : null);
    } catch (failure) { setError(errorMessage(failure, "The file could not be uploaded. Please try again.")); }
    finally { setBusy(""); }
  }
  async function removeFile() {
    setBusy("remove");
    setError("");
    try { await remove(); setPreview(null); }
    catch (failure) { setError(errorMessage(failure, "The file could not be removed. Please try again.")); }
    finally { setBusy(""); }
  }

  const message = error || (!document ? required : "");
  const inputId = `ob-doc-${id}`;
  return (
    <section className={`ob-doc${message ? " has-error" : ""}${document ? " is-done" : ""}`} aria-labelledby={`${inputId}-title`}>
      <div className="ob-doc-thumb" aria-hidden="true">
        {preview && document ? <img src={preview} alt="" /> : document ? <CheckIcon /> : <FileTextIcon />}
      </div>
      <div className="ob-doc-body">
        <h3 id={`${inputId}-title`}>
          {title} <span className={`ob-tag ob-tag-${requirement.toLowerCase()}`}>{requirement}</span>
        </h3>
        <p className="sc-hint" id={`${inputId}-hint`}>{text} {limitLabel(rule)}.</p>
        {document && (
          <p className="sc-doc-file">
            <CheckIcon aria-hidden="true" /> <span>{document.name || `${title}.${document.format}`}</span> <small className="ob-doc-size">· {fileSize(document.bytes)}</small>
          </p>
        )}
        {document?.check === "pending" && (
          <p className="sc-hint" role="status">Received. GreenFarm checks every document for malware before reviewing it; you don't need to do anything.</p>
        )}
        {busy === "upload" && <Progress percent={percent} label={`Uploading ${title}`} />}
        {message && <p className="sc-error" id={`${inputId}-error`} role="alert">{message}</p>}
      </div>
      <div className="ob-doc-actions">
        <label className={`sc-button sc-button-ghost sc-button-small${busy ? " is-busy" : ""}`}>
          {document ? <RefreshCwIcon aria-hidden="true" /> : <UploadIcon aria-hidden="true" />}
          {busy === "upload" ? uploadStage(percent) : document ? "Replace" : "Upload"}
          <input id={inputId} type="file" className="sc-file-input" accept={acceptOf(rule)} disabled={Boolean(busy)}
            aria-labelledby={`${inputId}-title`} aria-describedby={`${inputId}-hint${message ? ` ${inputId}-error` : ""}`} onChange={choose} />
        </label>
        {document && (
          <button type="button" className="sc-link-button" disabled={Boolean(busy)} onClick={removeFile} aria-label={`Remove ${title}`}>
            <Trash2Icon aria-hidden="true" /> {busy === "remove" ? "Removing…" : "Remove"}
          </button>
        )}
      </div>
    </section>
  );
}
