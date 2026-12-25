/**
 * CategoryModal: adds a category or edits one: name, address (slug), description, picture, whether shoppers see it, and
 * the text search engines show. Module: pages/admin/catalogue; used by AdminCategories.
 * Props: editing (a new one, perhaps with a name and slug filled in, or the category), onClose, onSaved.
 * API: categoriesApi.create and update; the shop's own category list is then fetched afresh.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import SeoFields from "../../../components/admin/SeoFields";
import { Notice } from "../../../components/admin/States";
import { categoriesApi, type StoreCategory } from "../../../frontApisRoute/categories";
import { invalidateStoreCategories } from "../../../hooks/useStoreCategories";
import CategoryImageField from "../components/CategoryImageField";
import { validCategoryImageUrl } from "../lib/categoryImages";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

// Same rule as the server, so the preview matches what gets saved.
const slugify = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

export type Editing =
  | { mode: "create"; name: string; slug: string }
  | { mode: "edit"; category: StoreCategory };

export default function CategoryModal({
  editing,
  onClose,
  onSaved,
}: {
  editing: Editing;
  onClose: () => void;
  onSaved: () => void;
}) {
  const existing = editing.mode === "edit" ? editing.category : null;
  const [name, setName] = useState(
    existing?.name ?? (editing.mode === "create" ? editing.name : ""),
  );
  const [slug, setSlug] = useState(
    existing?.slug ?? (editing.mode === "create" ? editing.slug : ""),
  );
  const [image, setImage] = useState(existing?.image ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [seoTitle, setSeoTitle] = useState(existing?.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(
    existing?.seoDescription ?? "",
  );
  const [seoImage, setSeoImage] = useState(existing?.seoImage ?? "");
  const [uploading, setUploading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [slugTouched, setSlugTouched] = useState(
    editing.mode === "create" && !!editing.slug,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const finalSlug = existing
    ? existing.slug
    : slugTouched
      ? slug
      : slugify(name);
  const valid =
    name.trim() &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(finalSlug) &&
    validCategoryImageUrl(image) &&
    !previewError &&
    !uploading &&
    (!seoImage.trim() || /^https:\/\/\S+$/i.test(seoImage.trim()));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError("");
    try {
      const fields = {
        name: name.trim(),
        image: image.trim(),
        description: description.trim(),
        isActive,
        seoTitle: seoTitle.trim(),
        seoDescription: seoDescription.trim(),
        seoImage: seoImage.trim(),
      };
      if (existing) await categoriesApi.update(existing._id, fields);
      else await categoriesApi.create({ ...fields, slug: finalSlug });
      invalidateStoreCategories();
      toast.success(existing ? "Category updated" : `${name.trim()} added`);
      onSaved();
    } catch (error) {
      setError(
        errorMessage(error, "Unable to save the category"),
      );
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={saving || uploading}
      title={existing ? "Edit category" : "Add category"}
      description="Categories group products in the store's menus and filters."
      footer={
        <>
          <button
            type="button"
            className={`${ui.button} ${ui.secondary}`}
            onClick={onClose}
            disabled={saving || uploading}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="category-form"
            className={`${ui.button} ${ui.primary}`}
            disabled={!valid || saving}
          >
            {saving && (
              <LoaderCircleIcon className={ui.spin} aria-hidden="true" />
            )}{" "}
            {existing ? "Save changes" : "Add category"}
          </button>
        </>
      }
    >
      <form id="category-form" onSubmit={save} className={styles.stack16}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="category-name">
            Name
          </label>
          <input
            id="category-name"
            className={ui.input}
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Dairy & Eggs"
            autoFocus
          />
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="category-slug">
            Address in the shop
          </label>
          <input
            id="category-slug"
            className={`${ui.input} ${ui.mono}`}
            maxLength={60}
            value={finalSlug}
            readOnly={!!existing}
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(event.target.value.toLowerCase());
            }}
          />
          <span className={ui.hint}>
            {existing
              ? "Products are linked by it, so it can't change any more."
              : "Ends the link of its page. Small letters, numbers and hyphens."}
          </span>
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="category-description">
            Description <span className={ui.optional}>(optional)</span>
          </label>
          <textarea
            id="category-description"
            className={ui.textarea}
            maxLength={300}
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <CategoryImageField
          value={image}
          original={existing?.image ?? ""}
          disabled={saving}
          onChange={setImage}
          onBusy={setUploading}
          onPreviewError={setPreviewError}
        />
        {previewError && <Notice tone="error">{previewError}</Notice>}
        <label className={ui.switchRow}>
          <span className={ui.cellStack}>
            <span className={ui.cellPrimary}>Show it in the shop</span>
            <span className={ui.cellSecondary}>
              Off: it stays here, but shoppers no longer see it in the menus.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className={ui.switch}
            checked={isActive}
            disabled={saving}
            onChange={(event) => setIsActive(event.target.checked)}
          />
        </label>
        <SeoFields
          title={seoTitle}
          description={seoDescription}
          onTitle={setSeoTitle}
          onDescription={setSeoDescription}
          name={name}
          disabled={saving}
          fallbackDescription={
            description || `Shop ${name.trim() || "this category"} online.`
          }
          path={`/category/${finalSlug || "…"}`}
          image={{
            value: seoImage,
            onChange: setSeoImage,
            fallbackNote:
              "Leave empty to use the category image, or the site’s sharing image if there is none.",
          }}
        />
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
