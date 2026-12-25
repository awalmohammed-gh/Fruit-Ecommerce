/**
 * Image upload field: choose, preview, replace or remove an image, or paste a URL.
 * Feature: admin settings and content, and the seller workspace (Phase 9). Reusable across admin settings, banner, SEO
 * and category forms, and the seller product and business profile forms.
 * Props: label, value (the image URL), onChange, recommended size, and optional fit, upload category (its formats and
 * size limit come from hooks/useUploadRule.ts), upload folder, upload (a different upload call, e.g. the seller
 * workspace's own route) and onBusy (tells the parent form when an upload is in progress).
 * Checks the file type and size in the browser before uploading through uploadsApi; the server checks the file again,
 * thoroughly, and rebuilds it. Shows the upload's progress, then "Checking file…" until the server answers: the new
 * picture appears only once the server has accepted it. Problems are reported with a toast.
 */
import { useId, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import {
  ImageIcon,
  LoaderCircleIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useUploadRule } from "../../../hooks/useUploadRule";
import { acceptOf, formatBytes, formatsLabel, uploadProblem, uploadStage, type UploadCategory } from "../../../utils/uploadRules";
import {
  uploadsApi,
  type UploadFolder,
} from "../../../frontApisRoute/customers";
import { pictureSize } from "../../../utils/pictureSize";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

// The upload category of each admin folder, when the field doesn't name one.
const FOLDER_CATEGORY: Record<UploadFolder, UploadCategory> = { products: "product-image", content: "hero-banner", favicon: "favicon", brands: "brand-picture", flyer: "hero-banner" };

interface ImageFieldProps {
  label: string;
  value: string;
  onChange: (url: string) => void;
  /** The size the storefront shows it at, e.g. 1920 × 840 for the hero. */
  recommended: { width: number; height: number };
  note?: string;
  /** "cover" for photos that fill an area, "contain" for cut-outs like the van. */
  fit?: "cover" | "contain";
  optional?: boolean;
  error?: string | undefined;
  uploadedHint?: string;
  /** Shows the box for an image address at once, instead of behind "Use an image address instead". */
  addressShown?: boolean;
  /** Only pictures uploaded here: no box for an address from another website. The form judges the picture's size itself. */
  uploadOnly?: boolean;
  /** Another button beside Replace and Remove. */
  extra?: ReactNode;
  onBusy?: (busy: boolean) => void;
  /** Which upload this is: its formats and size limit. Defaults to the folder's. */
  category?: UploadCategory;
  folder?: UploadFolder;
  /** Replaces the admin upload call. The seller workspace passes its own, vendor-scoped upload route. */
  upload?: (file: File, onProgress: (percent: number) => void) => Promise<{ url: string }>;
}

// Upload, preview, replace or remove a content image. Uses the same upload endpoint as product photos.
export default function ImageField({
  label,
  value,
  onChange,
  recommended,
  note,
  fit = "cover",
  optional,
  error,
  onBusy,
  uploadedHint = "Save to publish it on the store.",
  addressShown = false,
  uploadOnly = false,
  extra,
  category,
  folder = "content",
  upload: uploadFile,
}: ImageFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const rule = useUploadRule(category ?? FOLDER_CATEGORY[folder]);
  // null when idle; otherwise how much has been sent (100: the server is checking the file).
  const [progress, setProgress] = useState<number | null>(null);
  const uploading = progress !== null;
  const [url, setUrl] = useState("");
  const [broken, setBroken] = useState<string | null>(null);

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading) return;
    const problem = uploadProblem(file, rule);
    if (problem) return void toast.error(problem);
    const size = uploadOnly ? null : await pictureSize(file);
    if (
      size &&
      (size.width < recommended.width * 0.75 ||
        size.height < recommended.height * 0.75)
    ) {
      toast.warning("This image is smaller than recommended", {
        description: `It is ${size.width} × ${size.height} px. ${recommended.width} × ${recommended.height} px or larger stays sharp.`,
      });
    } else if (
      size &&
      recommended.width === recommended.height &&
      size.width !== size.height
    ) {
      toast.warning("This image isn't square", {
        description: `It is ${size.width} × ${size.height} px, so browsers will squeeze it. A square image looks best.`,
      });
    }
    setProgress(0);
    onBusy?.(true);
    try {
      const sent = uploadFile ? uploadFile(file, setProgress) : uploadsApi.image(file, folder, setProgress);
      onChange((await sent).url);
      toast.success("Image uploaded", { description: uploadedHint });
    } catch (failure) {
      toast.error(errorMessage(failure, "The image could not be uploaded"));
    } finally {
      setProgress(null);
      onBusy?.(false);
    }
  };

  const applyUrl = () => {
    const next = url.trim();
    if (!/^https:\/\/\S+$/i.test(next))
      return void toast.error(
        "Paste an image address that starts with https://",
      );
    onChange(next);
    setUrl("");
  };

  const address = (
    <div className={s.urlRow}>
      <input
        className={`${ui.input} ${s.urlInput}`}
        type="url"
        inputMode="url"
        placeholder="https://…"
        value={url}
        aria-label={`${label} address`}
        onChange={(event) => setUrl(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            applyUrl();
          }
        }}
      />
      <button
        type="button"
        className={`${ui.button} ${ui.secondary}`}
        onClick={applyUrl}
      >
        Use
      </button>
    </div>
  );
  const showImage = value && broken !== value;
  return (
    <div className={ui.field} role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className={ui.label}>
        {label}
        {optional && <span className={ui.optional}> (optional)</span>}
      </span>
      <div className={addressShown ? s.imageWrap : s.image}>
        <div
          className={s.imageFrame}
          style={{
            aspectRatio: `${recommended.width} / ${recommended.height}`,
          }}
        >
          {showImage ? (
            <img
              src={value}
              alt={`${label} preview`}
              style={{ objectFit: fit }}
              onError={() => setBroken(value)}
            />
          ) : (
            <span className={s.imageEmpty}>
              <ImageIcon aria-hidden="true" />
              {value ? "Image can't be loaded" : "No image yet"}
            </span>
          )}
        </div>
        <div className={s.imageSide}>
          <span className={ui.hint}>
            <strong>
              Recommended: {recommended.width} × {recommended.height} px.
            </strong>{" "}
            {formatsLabel(rule)}, up to {formatBytes(rule.maxBytes)}.
            {note ? ` ${note}` : ""}
          </span>
          <div className={s.imageButtons}>
            <input
              ref={input}
              type="file"
              accept={acceptOf(rule)}
              className={s.fileInput}
              onChange={upload}
              tabIndex={-1}
              aria-hidden="true"
            />
            <button
              type="button"
              className={`${ui.button} ${ui.secondary} ${ui.small}`}
              onClick={() => input.current?.click()}
              disabled={uploading}
            >
              {uploading ? (
                <LoaderCircleIcon className={ui.spin} aria-hidden="true" />
              ) : (
                <UploadIcon aria-hidden="true" />
              )}
              {uploading
                ? uploadStage(progress)
                : value
                  ? "Replace image"
                  : "Upload image"}
            </button>
            {value && (
              <button
                type="button"
                className={`${ui.button} ${ui.ghost} ${ui.small}`}
                onClick={() => onChange("")}
                disabled={uploading}
              >
                <Trash2Icon aria-hidden="true" /> Remove
              </button>
            )}
            {extra}
          </div>
          {uploadOnly ? null : addressShown ? (
            <div className={s.address}>
              <span className={ui.hint}>Is the picture already on a website? Paste its address here instead.</span>
              {address}
            </div>
          ) : (
            <details className={s.details}>
              <summary>Use an image address instead</summary>
              {address}
            </details>
          )}
          {error && (
            <span className={s.error} role="alert">
              {error}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
