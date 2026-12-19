/**
 * Seller add / edit listing page (Phase 9), at /seller/:slug/products/new and /seller/:slug/products/:id.
 *
 * Fields: name, description, storage, category (the store's active categories), unit, selling price, optional
 * original price (a discount), stock, organic label, main photo (upload or URL) and publication (draft or published;
 * an archived listing can be restored to draft). Shows the listing's review state and explains which edits send it
 * back to GreenFarm for review. Layout and controls follow the admin product form (Panel, ImageField, admin classes).
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: catalog:read; the Add product entry needs catalog:write).
 * State: form (strings while typing), errors, serverError, saving, uploading, confirmArchive, archiving.
 * Hooks: useSellerWorkspace, useResource (the listing when editing), useStoreCategories, useParams, useNavigate.
 * API: GET/POST/PATCH/DELETE /api/vendors/:slug/products[/:id], POST /api/vendors/:slug/uploads/product-image.
 * States: loading, not found (another business's or a deleted ID gives 404), read-only (no catalog:write, or the
 * business can't sell yet), validation errors next to fields, server errors above the form.
 *
 * Security: the server assigns the owner from the membership, checks catalog:write and selling eligibility, and
 * validates every field. Nothing here sends a vendor ID; an ID in the address only finds this business's listing.
 */
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArchiveIcon, ArrowLeftIcon, LoaderCircleIcon, PackageSearchIcon, SaveIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Badge from "../../components/admin/Badge";
import { ConfirmDialog } from "../../components/admin/Modal";
import { EmptyState, ErrorState, LoadingState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../components/toast/toast";
import { useResource } from "../../hooks/useResource";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { sellerApi, type SellerProduct, type SellerProductInput } from "../../frontApisRoute/vendors";
import ImageField from "../admin/settings/ImageField";
import pages from "../admin/pages.module.css";
import { date, money } from "../admin/lib/format";
import { discountPreview } from "../admin/lib/useCategories";
import { listingState } from "./lib/listings";
import { sellerReady } from "./lib/navigation";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

interface FormState {
  name: string; description: string; storage: string; category: string; unit: string; image: string;
  price: string; originalPrice: string; stock: string; isOrganic: boolean; publicationStatus: SellerProductInput["publicationStatus"];
}
type Field = keyof FormState;

const blank: FormState = {
  name: "", description: "", storage: "", category: "", unit: "", image: "", price: "", originalPrice: "", stock: "0",
  isOrganic: false, publicationStatus: "draft",
};

function formFor(product: SellerProduct): FormState {
  return {
    name: product.name, description: product.description, storage: product.storage ?? "", category: product.category,
    unit: product.unit, image: product.image, price: String(product.price),
    originalPrice: product.originalPrice > product.price ? String(product.originalPrice) : "",
    stock: String(product.stock), isOrganic: !!product.isOrganic, publicationStatus: product.publicationStatus ?? "published",
  };
}

/** Checks the form like the server does, so most mistakes show next to their field before saving. */
function validate(form: FormState) {
  const errors: Partial<Record<Field, string>> = {};
  if (!form.name.trim()) errors.name = "Enter the product name.";
  if (!form.description.trim()) errors.description = "Describe the product.";
  if (!form.category) errors.category = "Choose a category.";
  if (!form.unit.trim()) errors.unit = "Enter the unit, e.g. 1kg or 1 bunch.";
  if (!form.image.trim()) errors.image = "Add a photo.";
  const price = Number(form.price);
  if (form.price.trim() === "" || !Number.isFinite(price) || price < 0) errors.price = "Enter a price of zero or more.";
  if (form.originalPrice.trim() !== "") {
    const original = Number(form.originalPrice);
    if (!Number.isFinite(original) || original < 0) errors.originalPrice = "Enter a price of zero or more, or leave it blank.";
    else if (!errors.price && original < price) errors.originalPrice = "The original price can't be lower than the selling price.";
  }
  const stock = Number(form.stock);
  if (form.stock.trim() === "" || !Number.isInteger(stock) || stock < 0) errors.stock = "Stock must be a whole number of zero or more.";
  return errors;
}

export default function SellerProductForm() {
  const { seller, path } = useSellerWorkspace();
  const { id } = useParams();
  const editing = id !== undefined && id !== "new";
  // Scoped to the listing, so editing another listing never opens with this one's form.
  const listing = useResource(editing ? `seller-product:${seller.slug}:${id}` : null, () => sellerApi.product(seller.slug, id!), editing ? `${seller.slug}:${id}` : null);
  if (!editing) return <ListingForm key="new" />;
  if (listing.data) return <ListingForm key={listing.data.product._id} product={listing.data.product} onChanged={listing.reload} />;
  if (listing.errorStatus === 404 || listing.errorStatus === 400)
    return <EmptyState icon={PackageSearchIcon} title="Listing not found" text="It may belong to another business, or the address is wrong."
      action={<Link to={path("products")} className={`${ui.button} ${ui.secondary}`}>Back to products</Link>} />;
  if (listing.error) return <ErrorState message={listing.error} onRetry={listing.reload} />;
  return <LoadingState label="Loading listing" />;
}

/** The form itself. Props: product (absent when adding), onChanged (reload after archiving or restoring). */
function ListingForm({ product, onChanged }: { product?: SellerProduct; onChanged?: () => void }) {
  const { seller, path } = useSellerWorkspace();
  const navigate = useNavigate();
  const categories = useStoreCategories();
  const [form, setForm] = useState<FormState>(product ? formFor(product) : blank);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const canWrite = seller.permissions.includes("catalog:write") && sellerReady(seller);
  const trusted = seller.trustedSeller === true;
  const state = product ? listingState(product, trusted) : null;
  // Phase 10: a listing GreenFarm removed is read-only; only GreenFarm can reinstate it.
  const locked = state?.state === "archived" || state?.state === "removed";
  const price = Number(form.price);
  const original = form.originalPrice.trim() === "" ? price : Number(form.originalPrice);
  const discount = discountPreview(price, original);
  const categoryMissing = !!form.category && !categories.categories.some(category => category.slug === form.category);

  const set = <K extends Field>(key: K, value: FormState[K]) => {
    setForm(current => ({ ...current, [key]: value }));
    setErrors(current => ({ ...current, [key]: undefined }));
    setServerError("");
  };
  const fieldProps = (key: Field) => ({ "aria-invalid": !!errors[key] || undefined, "aria-describedby": errors[key] ? `${key}-error` : undefined });
  const fieldError = (key: Field) => errors[key] ? <span id={`${key}-error`} className={ui.hint} role="alert" style={{ color: "var(--gf-danger)" }}>{errors[key]}</span> : null;

  /** Saves the listing. publish chooses the publication on create; editing keeps the chosen visibility. */
  const save = async (publish?: boolean) => {
    if (saving || uploading || !canWrite) return;
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length) { setServerError("Check the highlighted fields."); return; }
    setSaving(true);
    setServerError("");
    const input: SellerProductInput = {
      name: form.name.trim(), description: form.description.trim(), storage: form.storage.trim(), category: form.category,
      unit: form.unit.trim(), image: form.image.trim(), price, stock: Number(form.stock), isOrganic: form.isOrganic,
      originalPrice: form.originalPrice.trim() === "" ? null : Number(form.originalPrice),
      publicationStatus: product ? form.publicationStatus : publish ? "published" : "draft",
    };
    try {
      const result = product ? await sellerApi.updateProduct(seller.slug, product._id, input) : await sellerApi.createProduct(seller.slug, input);
      const next = listingState(result.product, trusted);
      toast.success(product ? `${result.product.name} saved · ${next.label}` : `${result.product.name} added · ${next.label}`);
      navigate(path("products"));
    } catch (failure) {
      setServerError(errorMessage(failure, "Unable to save the listing"));
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save();
  };

  const archive = async () => {
    if (!product) return;
    setArchiving(true);
    try {
      await sellerApi.archiveProduct(seller.slug, product._id);
      toast.success(`${product.name} archived`);
      navigate(path("products"));
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to archive the listing"));
      setArchiving(false);
      setConfirmArchive(false);
    }
  };

  const restore = async () => {
    if (!product) return;
    setSaving(true);
    try {
      await sellerApi.updateProduct(seller.slug, product._id, { publicationStatus: "draft" });
      toast.success(`${product.name} restored as a draft`);
      onChanged?.();
    } catch (failure) {
      setServerError(errorMessage(failure, "Unable to restore the listing"));
    } finally { setSaving(false); }
  };

  return (
    <div className={styles.page}>
      <PageHeader title={product ? "Edit listing" : "Add product"}
        description={product?.updatedAt ? `Last updated ${date(product.updatedAt, true)}` : trusted
          ? "List a product in the GreenFarm store. As a trusted seller, your listings go live as soon as you publish them."
          : "List a product in the GreenFarm store. GreenFarm reviews new listings before they go live."}
        actions={<Link to={path("products")} className={`${ui.button} ${ui.secondary}`}><ArrowLeftIcon aria-hidden="true" /> Back to products</Link>} />

      {!canWrite && <Notice tone="info">{seller.permissions.includes("catalog:write")
        ? "Your business can't list products right now. Complete your business profile, or check that the business isn't paused."
        : "You can view this listing. Your role doesn't include editing products."}</Notice>}
      {state?.state === "removed" && <Notice tone="error">
        GreenFarm removed this listing from the store{product?.moderationNote ? <>: <strong>{product.moderationNote}</strong></> : "."} It can't be edited or published again. Contact GreenFarm if you think this is a mistake.
      </Notice>}
      {state?.state === "rejected" && product?.moderationNote && <Notice tone="warning">
        GreenFarm didn't approve this listing: <strong>{product.moderationNote}</strong> Fix it and save to send it for review again.
      </Notice>}
      {state?.state === "archived" && <Notice tone="warning">This listing is archived and hidden from the store. Restore it as a draft to edit and publish it again.</Notice>}

      <form onSubmit={submit} noValidate className={pages.stack16}>
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <fieldset disabled={!canWrite || locked} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <div className={pages.formLayout}>
            <div className={pages.stack16}>
              <Panel title="Basic information" description="What shoppers see on the product card and page.">
                <div className={ui.formGrid}>
                  <div className={`${ui.field} ${ui.span2}`}>
                    <label className={ui.label} htmlFor="listing-name">Product name</label>
                    <input id="listing-name" className={ui.input} maxLength={120} value={form.name} onChange={event => set("name", event.target.value)} placeholder="e.g. Kontomire, 1 bunch" {...fieldProps("name")} />
                    {fieldError("name")}
                  </div>
                  <div className={`${ui.field} ${ui.span2}`}>
                    <label className={ui.label} htmlFor="listing-description">Description</label>
                    <textarea id="listing-description" className={ui.textarea} maxLength={1000} value={form.description} onChange={event => set("description", event.target.value)} {...fieldProps("description")} />
                    {fieldError("description") || <span className={ui.hint}>{form.description.length}/1000</span>}
                  </div>
                  <div className={`${ui.field} ${ui.span2}`}>
                    <label className={ui.label} htmlFor="listing-storage">Storage instructions <span className={ui.optional}>(optional)</span></label>
                    <textarea id="listing-storage" className={ui.textarea} maxLength={600} value={form.storage} onChange={event => set("storage", event.target.value)} placeholder="e.g. Keep in a cool, dry place." />
                  </div>
                  <div className={ui.field}>
                    <label className={ui.label} htmlFor="listing-category">Category</label>
                    <select id="listing-category" className={ui.select} value={form.category} onChange={event => set("category", event.target.value)} {...fieldProps("category")}>
                      <option value="">{categories.loading && !categories.data ? "Loading categories…" : "Select a category"}</option>
                      {categoryMissing && <option value={form.category}>{categories.nameOf(form.category)}</option>}
                      {categories.categories.map(category => <option key={category.slug} value={category.slug}>{category.name}</option>)}
                    </select>
                    {fieldError("category") || (categories.error ? <span className={ui.hint}>Categories couldn't load. <button type="button" className={pages.textLink} onClick={categories.reload}>Try again</button></span> : null)}
                  </div>
                  <div className={ui.field}>
                    <label className={ui.label} htmlFor="listing-unit">Unit</label>
                    <input id="listing-unit" className={ui.input} maxLength={30} value={form.unit} onChange={event => set("unit", event.target.value)} placeholder="e.g. 1kg, 1 bunch, 12 pieces" {...fieldProps("unit")} />
                    {fieldError("unit") || <span className={ui.hint}>The amount one purchase includes.</span>}
                  </div>
                </div>
              </Panel>

              <Panel title="Photo" description="JPG, PNG or WebP. GreenFarm checks every photo and removes hidden details such as location.">
                <ImageField label="Main photo" value={form.image} onChange={url => set("image", url)} recommended={{ width: 800, height: 800 }}
                  error={errors.image} onBusy={setUploading} uploadedHint="Save the listing to use it."
                  category="product-image" upload={(file, onProgress) => sellerApi.uploadImage(seller.slug, "product", file, onProgress)} />
              </Panel>

              <Panel title="Pricing" description="Add an original price to show a discount. Price changes don't need a new review.">
                <div className={ui.formGrid}>
                  <div className={ui.field}>
                    <label className={ui.label} htmlFor="listing-price">Selling price</label>
                    <div className={ui.affix}><span className={ui.affixText}>GHS</span>
                      <input id="listing-price" className={`${ui.input} ${ui.num}`} type="number" min={0} step="0.01" inputMode="decimal" value={form.price} onChange={event => set("price", event.target.value)} placeholder="0.00" {...fieldProps("price")} />
                    </div>
                    {fieldError("price") || <span className={ui.hint}>What shoppers pay.</span>}
                  </div>
                  <div className={ui.field}>
                    <label className={ui.label} htmlFor="listing-original">Original price <span className={ui.optional}>(optional)</span></label>
                    <div className={ui.affix}><span className={ui.affixText}>GHS</span>
                      <input id="listing-original" className={`${ui.input} ${ui.num}`} type="number" min={0} step="0.01" inputMode="decimal" value={form.originalPrice} onChange={event => set("originalPrice", event.target.value)} placeholder="Blank if not on sale" {...fieldProps("originalPrice")} />
                    </div>
                    {fieldError("originalPrice") || <span className={ui.hint}>Shown struck through next to the selling price.</span>}
                  </div>
                  <div className={`${ui.field} ${ui.span2}`}>
                    <span className={ui.label}>Discount</span>
                    <div className={pages.inlineStatus}>
                      {discount > 0 ? <Badge tone="deal">{discount}% off · shoppers save {money(original - price)}</Badge> : <Badge tone="neutral">No discount</Badge>}
                    </div>
                  </div>
                </div>
              </Panel>

              <Panel title="Stock" description="Listings with 0 stock stay visible as out of stock. Stock changes don't need a new review.">
                <div className={ui.formGrid}>
                  <div className={ui.field}>
                    <label className={ui.label} htmlFor="listing-stock">Units in stock</label>
                    <input id="listing-stock" className={`${ui.input} ${ui.num}`} type="number" min={0} step={1} inputMode="numeric" value={form.stock} onChange={event => set("stock", event.target.value)} {...fieldProps("stock")} />
                    {fieldError("stock")}
                  </div>
                  <div className={ui.field}>
                    <span className={ui.label}>Organic</span>
                    <label className={ui.switchRow}>
                      <span className={ui.cellStack}><span className={ui.cellPrimary}>Certified organic</span><span className={ui.cellSecondary}>Shows the organic label and filter</span></span>
                      <input type="checkbox" role="switch" className={ui.switch} checked={form.isOrganic} onChange={event => set("isOrganic", event.target.checked)} />
                    </label>
                  </div>
                </div>
              </Panel>
            </div>

            <aside className={pages.formAside}>
              <Panel title="Visibility">
                <div className={pages.stack16}>
                  {state && <div className={pages.inlineStatus}><span className={ui.hint}>Now</span><Badge tone={state.tone}>{state.label}</Badge></div>}
                  {state && <p className={ui.hint} style={{ margin: 0 }}>{state.explanation}</p>}
                  {product && !locked && (
                    <div className={ui.field}>
                      <label className={ui.label} htmlFor="listing-visibility">After saving</label>
                      <select id="listing-visibility" className={ui.select} value={form.publicationStatus} onChange={event => set("publicationStatus", event.target.value as FormState["publicationStatus"])}>
                        <option value="published">Published</option>
                        <option value="draft">Draft (hidden)</option>
                      </select>
                    </div>
                  )}
                  {product && !locked && <span className={ui.hint}>{trusted
                    ? "As a trusted seller, your changes go live without a new review."
                    : "Changing the name, description, storage, category, unit, photo or organic label sends the listing back to GreenFarm for review."}</span>}
                  {!product && <span className={ui.hint}>{trusted
                    ? "Publish to put it in the store straight away, or save a draft to finish later."
                    : "Publish to send it to GreenFarm for review, or save a draft to finish later."}</span>}
                </div>
              </Panel>
            </aside>
          </div>
        </fieldset>

        {canWrite && (
          <div className={pages.actionBar}>
            {product && state?.state !== "archived" && (
              <button type="button" className={`${ui.button} ${ui.dangerOutline}`} onClick={() => setConfirmArchive(true)} disabled={saving}>
                <ArchiveIcon aria-hidden="true" /> Archive
              </button>
            )}
            <div className={pages.actionBarEnd}>
              {state?.state === "archived" ? (
                <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => void restore()} disabled={saving}>
                  {saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Restore as draft
                </button>
              ) : state?.state === "removed" ? null : product ? (
                <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={saving || uploading}>
                  {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />} {saving ? "Saving…" : "Save changes"}
                </button>
              ) : (
                <>
                  <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={saving || uploading} onClick={() => void save(false)}>Save as draft</button>
                  <button type="button" className={`${ui.button} ${ui.primary}`} disabled={saving || uploading} onClick={() => void save(true)}>
                    {saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} {trusted ? "Publish" : "Publish for review"}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </form>

      <ConfirmDialog open={confirmArchive} busy={archiving} onClose={() => setConfirmArchive(false)} onConfirm={() => void archive()}
        title="Archive this listing?" confirmLabel="Archive listing"
        message={<><strong>{product?.name}</strong> will be removed from the store. Orders that already include it keep their details, and you can restore it later from the Archived tab.</>} />
    </div>
  );
}
