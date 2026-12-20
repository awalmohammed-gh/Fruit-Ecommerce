/**
 * Create and edit form for a GreenFarm product (/admin/products/new and /admin/products/:id/edit).
 * Feature: catalogue management (platform side).
 * Loads an existing product through the management endpoint (getManaged), so a listing that is hidden from
 * the public can still be edited. How it is sold (units, sizes, prices, stock, SKUs) is edited with
 * SellingOptionsEditor; only changed options are sent, and their stock only when it was edited (utils/optionForm.ts),
 * so a sale made meanwhile is never overwritten. What the product is (ProductTypePicker, suggested from its name) decides
 * the units and sizes offered; a new product needs one, a product from before types existed can stay without.
 * Quick Entry (new products only, components/admin/QuickEntry.tsx) fills in this same form from a written text.
 * Fields are checked in the browser for quick feedback, and the server checks
 * them again. Shows a loading state, an error with retry, and inline field errors.
 */
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeftIcon, ImageIcon, LoaderCircleIcon, PlusIcon, SaveIcon, Trash2Icon, UploadIcon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import SeoFields from "../../components/admin/SeoFields";
import { OptionsStockBadge } from "../../components/admin/Badge";
import ProductTypePicker, { TypeSuggestion } from "../../components/admin/ProductTypePicker";
import Choices from "../../components/admin/Choices";
import QuickEntry, { EntryChoice, QuickSummary, type EntryWay } from "../../components/admin/QuickEntry";
import type { QuickResult } from "../../utils/quickEntry";
import SellingOptionsEditor from "../../components/admin/SellingOptionsEditor";
import { ConfirmDialog } from "../../components/admin/Modal";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import { productsApi, type AdminProduct, type ProductInput } from "../../frontApisRoute/products";
import { uploadsApi } from "../../frontApisRoute/customers";
import { useAdminStats } from "./lib/AdminStats";
import { useCategories } from "./lib/useCategories";
import { useLowStockThreshold } from "./lib/settings";
import { useResource } from "../../hooks/useResource";
import { useUploadRule } from "../../hooks/useUploadRule";
import { useSellingUnits } from "../../hooks/useSellingUnits";
import { useProductTypes } from "../../hooks/useProductTypes";
import { categoryOf, hasTypes, type ProductCatalogue } from "../../utils/productTypes";
import { ApiError } from "../../frontApisRoute/client";
import { blankOption, checkOptions, draftOf, optionInputs, shownLabel, withFreshStock, type SellingUnit } from "../../utils/optionForm";
import { optionsOf } from "../../utils/sellingOptions";
import { acceptOf, limitLabel, uploadProblem, uploadStage } from "../../utils/uploadRules";
import { date, money } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";

interface FormState { name: string; description: string; category: string; productType: string; image: string; isOrganic: boolean; seoTitle: string; seoDescription: string; gallery: string[]; storage: string }

// Extra photos shown after the main image on the product page (the API allows the same number).
const MAX_GALLERY_PHOTOS = 4;

const blank: FormState = { name: "", description: "", category: "", productType: "", image: "", isOrganic: false, seoTitle: "", seoDescription: "", gallery: [], storage: "" };

function fromProduct(product: AdminProduct): FormState {
  return {
    name: product.name, description: product.description, category: product.category, productType: product.productType ?? "", image: product.image, isOrganic: product.isOrganic,
    seoTitle: product.seoTitle ?? "", seoDescription: product.seoDescription ?? "",
    gallery: product.gallery ?? [], storage: product.storage ?? "",
  };
}

// Same rules the API enforces, checked first so the admin gets field-level messages.
function validate(form: FormState, needsType: boolean) {
  const errors: Partial<Record<keyof FormState, string>> = {};
  if (!form.name.trim()) errors.name = "Enter a product name";
  if (!form.category) errors.category = "Choose a category";
  else if (needsType && !form.productType) errors.productType = 'Choose what kind of product this is. If it isn\'t listed, choose "Something else".';
  if (!/^https?:\/\/\S+$/i.test(form.image.trim())) errors.image = "Upload an image or paste an image URL";
  return errors;
}

export default function AdminProductForm() {
  const { id } = useParams();
  const product = useResource(`product:${id ?? "new"}`, async () => (id ? (await productsApi.getManaged(id)).product : null), id ?? "new");

  // The options need the selling units and product types, so the form waits for all of them.
  const { units, error: unitsError, reload: reloadUnits } = useSellingUnits();
  const types = useProductTypes();

  if ((id && !product.data) || !units || !types.catalogue) {
    const failed = id && product.error ? product : unitsError ? { error: unitsError, reload: reloadUnits } : types.error ? types : null;
    return (
      <>
        <PageHeader title={id ? "Edit product" : "Add product"} description={id ? "Update details, pricing, stock and the product image." : "Create a product customers can find and order."} />
        <Panel>{failed?.error ? <ErrorState message={failed.error} onRetry={failed.reload} /> : <LoadingState label="Loading product" />}</Panel>
      </>
    );
  }
  return <ProductForm key={product.data?._id ?? "new"} units={units} catalogue={types.catalogue} product={product.data ?? null} />;
}

/** The form itself. Props: units (the selling units), catalogue (subcategories and product types), product (null when adding). */
function ProductForm({ units, catalogue, product }: { units: SellingUnit[]; catalogue: ProductCatalogue; product: AdminProduct | null }) {
  const navigate = useNavigate();
  const stats = useAdminStats();
  const threshold = useLowStockThreshold();
  const categories = useCategories();
  const [form, setForm] = useState<FormState>(product ? fromProduct(product) : blank);
  // The product's type decides the units and sizes offered. Changing it holds every option to the new one.
  const type = catalogue.types.find((entry) => entry.code === form.productType) ?? null;
  const rules = { type, changed: form.productType !== (product?.productType ?? "") };
  // A product from before types existed may stay without one; a type that was set is never left empty.
  const needsType = hasTypes(catalogue, form.category) && (!product || !!product.productType);
  const [drafts, setDrafts] = useState(() => (product ? optionsOf(product).map((option) => draftOf(option, units, type)) : [blankOption("new-1")]));
  const optionCheck = checkOptions(drafts, units, rules);
  const [submitted, setSubmitted] = useState(false);
  // Quick Entry: the text, what it last filled in, and the form as it was when nothing was typed since.
  const [way, setWay] = useState<EntryWay>("manual");
  const [quickText, setQuickText] = useState("");
  const [quick, setQuick] = useState<QuickResult | null>(null);
  const filledPart = (from: FormState, options: typeof drafts) => JSON.stringify([from.name, from.category, from.productType, options]);
  const [start, setStart] = useState(() => filledPart(form, drafts));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [serverError, setServerError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  // How much of the current upload has been sent (100: the server is checking the file).
  const [uploadProgress, setUploadProgress] = useState(0);
  const photoRule = useUploadRule("product-image");

  const errors = validate(form, needsType);
  const shown = (key: keyof FormState) => (submitted || (quick && (key === "name" || key === "category" || key === "productType")) ? errors[key] : undefined);
  const fillIn = (result: QuickResult) => {
    const filled = { ...form, name: result.name, category: result.category, productType: result.productType };
    setForm(filled);
    setDrafts(result.drafts);
    setStart(filledPart(filled, result.drafts));
    setQuick(result);
    setWay("manual");
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const writing = !product && way === "quick";
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((current) => ({ ...current, [key]: value }));
  /** Another category can't keep the type, which belongs to one category. Nothing else that was typed changes. */
  const setCategory = (category: string, productType = type && categoryOf(catalogue, type) === category ? form.productType : "") => setForm((current) => ({ ...current, category, productType }));
  // What is typed, as a product, for the summary beside the form.
  const onSale = drafts.filter((draft) => draft.isActive);
  const typed = onSale.map((draft) => ({ _id: draft.key, label: shownLabel(draft, units, type), sellingUnit: draft.sellingUnit, price: Number(draft.price), stock: Math.max(0, Number(draft.stock) || 0) }));
  const prices = onSale.filter((draft) => draft.price.trim() && Number.isFinite(Number(draft.price))).map((draft) => Number(draft.price));
  const lowest = Math.min(...prices), highest = Math.max(...prices);
  const categoryMissing = !!form.category && !categories.options.some((option) => option.value === form.category);

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading) return;
    const problem = uploadProblem(file, photoRule);
    if (problem) return void toast.error(problem);
    setUploading(true);
    setUploadProgress(0);
    try {
      set("image", (await uploadsApi.image(file, "products", setUploadProgress)).url);
      toast.success("Image uploaded");
    } catch (error) {
      toast.error(errorMessage(error, "Upload failed"));
    } finally {
      setUploading(false);
    }
  };

  // Extra photos: each upload is added to the end; the product page shows them in this order.
  const uploadPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploadingPhoto) return;
    const problem = uploadProblem(file, photoRule);
    if (problem) return void toast.error(problem);
    setUploadingPhoto(true);
    setUploadProgress(0);
    try {
      const { url } = await uploadsApi.image(file, "products", setUploadProgress);
      setForm((current) => ({ ...current, gallery: [...current.gallery, url].slice(0, MAX_GALLERY_PHOTOS) }));
      toast.success("Photo added");
    } catch (error) {
      toast.error(errorMessage(error, "Upload failed"));
    } finally {
      setUploadingPhoto(false);
    }
  };
  const removePhoto = (url: string) => setForm((current) => ({ ...current, gallery: current.gallery.filter((photo) => photo !== url) }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    setServerError("");
    if (Object.keys(errors).length || Object.keys(optionCheck.errors).length || optionCheck.general) return void toast.error("Check the highlighted fields");
    const variants = optionInputs(drafts, units, type);
    const input: ProductInput = {
      name: form.name.trim(), description: form.description.trim(), category: form.category, image: form.image.trim(),
      isOrganic: form.isOrganic, ...(variants.length && { variants }),
      ...(form.productType && rules.changed && { productType: form.productType }),
      seoTitle: form.seoTitle.trim(), seoDescription: form.seoDescription.trim(),
      gallery: form.gallery, storage: form.storage.trim(),
    };
    setSaving(true);
    try {
      const result = product ? await productsApi.update(product._id, input) : await productsApi.create(input);
      toast.success(product ? `${result.product.name} updated` : `${result.product.name} added`);
      stats.refresh("products");
      navigate("/admin/products");
    } catch (error) {
      // Stock sold or changed since the form opened: show the new figures beside what was typed.
      if (product && error instanceof ApiError && error.currentStock !== undefined) {
        const fresh = await productsApi.getManaged(product._id).catch(() => null);
        if (fresh) setDrafts((current) => withFreshStock(current, optionsOf(fresh.product)));
      }
      setServerError(errorMessage(error, "Unable to save the product"));
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!product) return;
    setDeleting(true);
    try {
      await productsApi.remove(product._id);
      toast.success(`${product.name} deleted`);
      stats.refresh("products");
      navigate("/admin/products");
    } catch (error) {
      toast.error(errorMessage(error, "Unable to delete the product"));
      setDeleting(false);
    }
  };

  const field = (key: keyof FormState) => ({ "aria-invalid": !!shown(key), "aria-describedby": shown(key) ? `${key}-error` : undefined });
  const error = (key: keyof FormState) => shown(key) && <span id={`${key}-error`} className={ui.hint} style={{ color: "var(--gf-danger)" }}>{shown(key)}</span>;

  return (
    <>
      <PageHeader
        title={product ? "Edit product" : "Add product"}
        description={product ? `Last updated ${date(product.updatedAt, true)}` : "Create a product customers can find and order."}
        actions={<Link to="/admin/products" className={`${ui.button} ${ui.secondary}`}><ArrowLeftIcon aria-hidden="true" /> Back to products</Link>}
      />

      {!product && (
        <div className={`${styles.stack16} ${styles.before}`}>
          {(writing || !quick) && <EntryChoice way={way} onChange={setWay} />}
          {writing && <QuickEntry text={quickText} onText={setQuickText} catalogue={catalogue} units={units} categories={categories.options.map((option) => option.value)}
            filled={filledPart(form, drafts) !== start} onFill={fillIn} />}
          {!writing && quick && <QuickSummary result={quick} name={form.name} kind={[type?.name, categories.options.find((option) => option.value === form.category)?.label].filter(Boolean).join(", in ")}
            drafts={drafts} units={units} type={type} onChange={() => setWay("quick")} />}
        </div>
      )}
      <form onSubmit={submit} noValidate className={styles.stack16} hidden={writing}>
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <div className={styles.formLayout}>
          <div className={styles.stack16}>
            <Panel title="Basic information" description="What customers see on the product card and page.">
              <div className={ui.formGrid}>
                <div className={`${ui.field} ${ui.span2}`}>
                  <label className={ui.label} htmlFor="product-name">Product name</label>
                  <input id="product-name" className={ui.input} maxLength={120} value={form.name} onChange={(event) => set("name", event.target.value)} placeholder="e.g. Cheese" {...field("name")} />
                  {error("name")}
                  <TypeSuggestion catalogue={catalogue} name={form.name} value={form.productType} categories={categories.data?.categories ?? []} onUse={setCategory} />
                </div>
                <div className={`${ui.field} ${ui.span2}`}>
                  <label className={ui.label} htmlFor="product-description">Description <span className={ui.optional}>(optional)</span></label>
                  <textarea id="product-description" className={ui.textarea} maxLength={1000} value={form.description} onChange={(event) => set("description", event.target.value)}
                    placeholder="Creamy and delicious, perfect for pizzas and sandwiches, rich in calcium" {...field("description")} />
                  {error("description") || <span className={ui.hint}>Separate key benefits with commas. {form.description.length}/1000</span>}
                </div>
                <div className={`${ui.field} ${ui.span2}`}>
                  <label className={ui.label} htmlFor="product-storage">Storage instructions <span className={ui.optional}>(optional)</span></label>
                  <textarea id="product-storage" className={ui.textarea} maxLength={600} value={form.storage} onChange={(event) => set("storage", event.target.value)}
                    placeholder="e.g. Keep refrigerated at 1–4°C. Once opened, use within 3 days." />
                  <span className={ui.hint}>Shown under "Storage instructions" on the product page. Leave blank to hide it. {form.storage.length}/600</span>
                </div>
                <div className={`${ui.field} ${ui.span2}`}>
                  <span className={ui.label} id="product-category-label">Category</span>
                  <Choices control={{ id: "product-category", ...field("category") }} value={form.category} empty="Loading categories…" onChange={(category) => setCategory(category)}
                    groups={[{ choices: [...(categoryMissing ? [{ value: form.category, label: categories.nameOf(form.category) }] : []), ...categories.options] }]} />
                  {error("category") || <span className={ui.hint}>Missing one? <Link to="/admin/categories" className={styles.textLink}>Manage categories</Link></span>}
                </div>
                <ProductTypePicker catalogue={catalogue} category={form.category} value={form.productType} onChange={(code) => set("productType", code)} required={needsType} error={shown("productType")} />
                <div className={ui.field}>
                  <span className={ui.label}>Organic status</span>
                  <label className={ui.switchRow}>
                    <span className={ui.cellStack}><span className={ui.cellPrimary}>Certified organic</span><span className={ui.cellSecondary}>Shows the organic label and filter</span></span>
                    <input type="checkbox" role="switch" className={ui.switch} checked={form.isOrganic} onChange={(event) => set("isOrganic", event.target.checked)} />
                  </label>
                </div>
              </div>
            </Panel>

            <Panel title="Product selling options" description={`How customers can buy this product: by the bag, the olonka, the kilogram... Each option has its own price and stock, and is flagged as low stock below ${threshold}.`}>
              <SellingOptionsEditor drafts={drafts} units={units} rules={rules} errors={submitted ? optionCheck.errors : {}} general={submitted ? optionCheck.general : undefined}
                threshold={threshold} onChange={setDrafts} />
            </Panel>
            <Panel title="Search and sharing" description="How this product appears on Google and in shared links.">
              <SeoFields title={form.seoTitle} description={form.seoDescription} onTitle={(value) => set("seoTitle", value)} onDescription={(value) => set("seoDescription", value)}
                name={form.name} fallbackDescription={form.description} path={product?.slug ? `/products/${product.slug}` : "/products/…"} disabled={saving} />
            </Panel>
          </div>

          <aside className={styles.formAside}>
            <Panel title="Media" description={`${limitLabel(photoRule)}.`}>
              <div className={styles.stack16}>
                <div className={styles.imagePreview}>
                  {form.image && !errors.image ? <img src={form.image} alt="Product preview" /> : <span><ImageIcon aria-hidden="true" />No image yet</span>}
                </div>
                <div className={styles.uploadRow}>
                  <input ref={fileInput} type="file" accept={acceptOf(photoRule)} className={styles.fileInput} onChange={upload} tabIndex={-1} aria-hidden="true" />
                  <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => fileInput.current?.click()} disabled={uploading}>
                    {uploading ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <UploadIcon aria-hidden="true" />} {uploading ? uploadStage(uploadProgress) : "Upload image"}
                  </button>
                </div>
                <div className={ui.field}>
                  <label className={ui.label} htmlFor="product-image">Image URL</label>
                  <input id="product-image" className={ui.input} type="url" value={form.image} onChange={(event) => set("image", event.target.value)} placeholder="https://…" {...field("image")} />
                  {error("image")}
                </div>
                <div className={ui.field}>
                  <span className={ui.label} id="gallery-label">More photos <span className={ui.optional}>(optional, up to {MAX_GALLERY_PHOTOS})</span></span>
                  <div className={styles.galleryGrid} role="group" aria-labelledby="gallery-label">
                    {form.gallery.map((photo, index) => (
                      <div key={photo} className={styles.galleryTile}>
                        <img src={photo} alt={`Extra photo ${index + 1}`} />
                        <button type="button" onClick={() => removePhoto(photo)} aria-label={`Remove photo ${index + 1}`} disabled={saving}><XIcon aria-hidden="true" /></button>
                      </div>
                    ))}
                    {form.gallery.length < MAX_GALLERY_PHOTOS && (
                      <button type="button" className={styles.galleryAdd} onClick={() => galleryInput.current?.click()} disabled={uploadingPhoto || saving}>
                        <span>{uploadingPhoto ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <PlusIcon aria-hidden="true" />}{uploadingPhoto ? uploadStage(uploadProgress) : "Add photo"}</span>
                      </button>
                    )}
                  </div>
                  <input ref={galleryInput} type="file" accept={acceptOf(photoRule)} className={styles.fileInput} onChange={uploadPhoto} tabIndex={-1} aria-hidden="true" />
                  <span className={ui.hint}>Shown as thumbnails under the main image on the product page.</span>
                </div>
              </div>
            </Panel>

            <Panel title="Summary">
              <dl className={styles.summaryList}>
                <div><dt>Selling price</dt><dd>{!prices.length ? "–" : lowest === highest ? money(lowest) : `${money(lowest)} to ${money(highest)}`}</dd></div>
                <div><dt>Options available</dt><dd>{onSale.length}</dd></div>
                <div><dt>Availability</dt><dd>{typed.length ? <OptionsStockBadge threshold={threshold} product={{ _id: "typed", unit: "", price: 0, stock: typed.reduce((sum, option) => sum + option.stock, 0), variants: typed }} /> : "–"}</dd></div>
                <div><dt>Organic</dt><dd>{form.isOrganic ? "Yes" : "No"}</dd></div>
                {product && <div><dt>Rating</dt><dd>{product.rating.toFixed(1)} ({product.reviewCount} reviews)</dd></div>}
              </dl>
            </Panel>
          </aside>
        </div>

        <div className={styles.actionBar}>
          {product && (
            <button type="button" className={`${ui.button} ${ui.dangerOutline}`} onClick={() => setConfirmDelete(true)} disabled={saving}>
              <Trash2Icon aria-hidden="true" /> Delete
            </button>
          )}
          <div className={styles.actionBarEnd}>
            <Link to="/admin/products" className={`${ui.button} ${ui.secondary}`}>Cancel</Link>
            <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={saving || uploading || uploadingPhoto}>
              {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />}
              {saving ? "Saving…" : product ? "Update product" : "Save product"}
            </button>
          </div>
        </div>
      </form>

      <ConfirmDialog open={confirmDelete} busy={deleting} onClose={() => setConfirmDelete(false)} onConfirm={remove}
        title="Delete product?" confirmLabel="Delete product"
        message={<><strong>{product?.name}</strong> will be removed from the store permanently. To stop selling it for now, set its stock to 0 instead.</>} />
    </>
  );
}
