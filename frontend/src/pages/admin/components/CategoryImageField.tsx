/**
 * CategoryImageField: a category's picture in the category form: upload a new one or paste a link, with a preview, and
 * discard an unsaved replacement. Module: pages/admin/components; used by AdminCategories.
 * Props: value, original, disabled, onChange, onBusy (an upload is running), onPreviewError.
 * API: uploadsApi.image (the server stores it and returns a hosted address, saved like any other picture).
 */
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ImageIcon, LoaderCircleIcon, UploadIcon } from "lucide-react";
import { uploadsApi } from "../../../frontApisRoute/customers";
import ui from "../../../components/admin/ui.module.css";
import styles from "./CategoryImageField.module.css";
import { validCategoryImageUrl } from "../lib/categoryImages";
import { errorMessage } from "../../../components/toast/toast";
import { useUploadRule } from "../../../hooks/useUploadRule";
import { acceptOf, limitLabel, uploadProblem, uploadStage } from "../../../utils/uploadRules";

interface Props {
  value: string;
  original: string;
  disabled: boolean;
  onChange: (value: string) => void;
  onBusy: (busy: boolean) => void;
  onPreviewError: (message: string) => void;
}

/** The existing upload API returns a hosted URL; categories save that URL like any other image. */
export default function CategoryImageField({ value, original, disabled, onChange, onBusy, onPreviewError }: Props) {
  const [source, setSource] = useState<"upload" | "url">("upload");
  const [uploading, setUploading] = useState(false);
  // How much has been sent (100: the server is checking the file).
  const [progress, setProgress] = useState(0);
  const rule = useUploadRule("hero-banner");
  const [localPreview, setLocalPreview] = useState("");
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const preview = localPreview || (validCategoryImageUrl(value) ? value.trim() : "");

  useEffect(() => () => { if (localPreview) URL.revokeObjectURL(localPreview); }, [localPreview]);

  const chooseSource = (next: "upload" | "url") => {
    if (next === source || uploading) return;
    setSource(next);
    setError("");
    onPreviewError("");
    // Discard the unsaved replacement, preserving the existing category image.
    onChange(original);
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading) return;
    const problem = uploadProblem(file, rule);
    if (problem) return setError(problem);
    setUploading(true);
    setProgress(0);
    onBusy(true);
    setError("");
    onPreviewError("");
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      setLocalPreview(URL.createObjectURL(file));
      onChange((await uploadsApi.image(file, "content", setProgress)).url);
    } catch (failure) {
      setError(errorMessage(failure, "The image could not be uploaded. Try another file."));
    } finally {
      setLocalPreview("");
      setUploading(false);
      onBusy(false);
    }
  };

  return (
    <fieldset className={styles.field} disabled={disabled || uploading}>
      <legend className={ui.label}>Category image <span className={ui.optional}>(optional)</span></legend>
      <div className={styles.sources} role="radiogroup" aria-label="Category image source">
        {(["upload", "url"] as const).map((option) => (
          <label key={option} className={`${styles.source} ${source === option ? styles.selected : ""}`}>
            <input type="radio" name="category-image-source" checked={source === option} onChange={() => chooseSource(option)} />
            {option === "upload" ? "Upload Image" : "Use Image URL"}
          </label>
        ))}
      </div>
      <div className={styles.editor}>
        <div className={styles.preview}>
          {preview ? <img key={preview} src={preview} alt="Category image preview" onLoad={() => onPreviewError("")} onError={() => onPreviewError("The image could not be loaded. Check the URL or choose another image.")} />
            : <span><ImageIcon size={24} aria-hidden="true" />No image selected</span>}
        </div>
        <div className={styles.controls}>
          {source === "upload" ? <>
            <input ref={fileInput} type="file" accept={acceptOf(rule)} onChange={upload} hidden />
            <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => fileInput.current?.click()}>
              {uploading ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <UploadIcon aria-hidden="true" />}
              {uploading ? uploadStage(progress) : value ? "Replace image" : "Choose image"}
            </button>
            <p className={ui.hint}>{limitLabel(rule)}.<br />Recommended: 400 × 400 px.</p>
          </> : <div className={ui.field}>
            <label htmlFor="category-image-url" className={ui.label}>Image URL</label>
            <input id="category-image-url" className={ui.input} type="url" maxLength={2048} value={value} placeholder="https://example.com/images/fruits.jpg" aria-invalid={!validCategoryImageUrl(value)}
              onChange={(event) => { onPreviewError(""); onChange(event.target.value); }} />
            {!validCategoryImageUrl(value) && <p className={styles.error}>Enter a valid HTTP or HTTPS image URL.</p>}
            <p className={ui.hint}>Use a public image address. The preview updates as you edit.</p>
          </div>}
          {value && <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => { onChange(""); onPreviewError(""); }}>Remove image</button>}
        </div>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </fieldset>
  );
}
