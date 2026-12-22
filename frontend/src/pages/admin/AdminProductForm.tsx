/**
 * Create and edit form for a GreenFarm product (/admin/products/new and /admin/products/:id/edit).
 * Feature: catalogue management (platform side).
 * Laid out like the seller's product form (pages/seller/SellerProductForm.tsx), and reusing its parts: four numbered
 * steps, one on screen at a time (the product; its photos and description; its sizes and prices; a check before
 * saving), each with its directions beside it ("What to do"), and every answer visible as a button, with no drop-downs.
 * The step is in the address (?step=photo, lib in pages/seller/lib/productSteps.ts), so the browser's Back button goes
 * to the previous step. A new product's steps open in order; a saved one opens at any step and saves from any step.
 * Admin-only parts stay: up to four extra photos, search and sharing (SEO), Manage categories, rating and Delete.
 * Loads an existing product through the management endpoint (getManaged), so a listing that is hidden from
 * the public can still be edited. How it is sold (units, sizes, prices, stock, SKUs) is edited with
 * SellingOptionsEditor; only changed options are sent, and their stock only when it was edited (utils/optionForm.ts),
 * so a sale made meanwhile is never overwritten. What the product is (ProductTypePicker, suggested from its name) decides
 * the units and sizes offered; a new product needs one, a product from before types existed can stay without.
 * Quick Entry (new products only, components/admin/QuickEntry.tsx) fills in this same form from a written text.
 * Fields are checked in the browser for quick feedback, and the server checks
 * them again. Shows a loading state, an error with retry, and inline field errors.
 */
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeftIcon, ArrowRightIcon, LoaderCircleIcon, PlusIcon, SaveIcon, Trash2Icon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import SeoFields from "../../components/admin/SeoFields";
import { OptionsStockBadge } from "../../components/admin/Badge";
import ProductTypePicker, { TypeSuggestion } from "../../components/admin/ProductTypePicker";
import Choices from "../../components/admin/Choices";
import QuickEntry, { EntryChoice, QuickSummary, type EntryWay } from "../../components/admin/QuickEntry";
import type { QuickResult } from "../../utils/quickEntry";
import { optional } from "../../components/admin/optionField";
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
import { categoryOf, hasTypes, suggestedType, type ProductCatalogue } from "../../utils/productTypes";
import { ApiError } from "../../frontApisRoute/client";
import { blankOption, checkOptions, draftOf, optionInputs, shownLabel, withFreshStock, type OptionDraft, type SellingUnit } from "../../utils/optionForm";
import { optionsOf } from "../../utils/sellingOptions";
import { acceptOf, uploadProblem, uploadStage } from "../../utils/uploadRules";
import ImageField from "./settings/ImageField";
import { date, money } from "./lib/format";
import ProductSteps, { ProductSummary, StepLayout } from "../seller/ProductSteps";
import { firstProblem, PRODUCT_STEPS, quickGuide, stepFromParam, stepNames, type ProductStep } from "../seller/lib/productSteps";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";
import steps from "../seller/ProductSteps.module.css";

interface FormState { name: string; description: string; category: string; productType: string; image: string; isOrganic: boolean; seoTitle: string; seoDescription: string; gallery: string[]; storage: string }
type Field = keyof FormState;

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

/** Which step each checked field is on; the selling options are on "prices". */
const stepOf: Partial<Record<Field, ProductStep>> = { name: "product", category: "product", productType: "product", image: "photo" };

// Same rules the API enforces, checked first so the admin gets field-level messages.
function validate(form: FormState, needsType: boolean) {
  const errors: Partial<Record<Field, string>> = {};
  if (!form.name.trim()) errors.name = "Enter the product name.";
  if (!form.category) errors.category = "Tap a category.";
  else if (needsType && !form.productType) errors.productType = 'Tap what kind of product this is. If it isn\'t here, tap "Something else".';
  if (!/^https?:\/\/\S+$/i.test(form.image.trim())) errors.image = "Upload a photo or paste an image address.";
  return errors;
}

/**
 * What to do on each step of the admin's form, in the order it is done (the seller's are in lib/productSteps.ts).
 * @param send what the save button says. @param threshold the stock below which an option is flagged as low.
 */
const adminGuide = (step: ProductStep, send: string, threshold: number): readonly string[] => ({
  product: [
    "Write the name of the product. We try to recognise it for you.",
    'Tap the category it belongs to. Missing one? Use "Manage categories".',
    "Tap what it is. This brings up the right packages and sizes later.",
  ],
  photo: [
    "Add one clear main photo: upload it, or paste an image address.",
    `If you have them, add up to ${MAX_GALLERY_PHOTOS} more photos. They show under the main one.`,
    "Write a description, how to store it and whether it is certified organic. All three are optional.",
  ],
  prices: [
    "Tap the package it is sold in, such as a bag or a bottle, and then its size.",
    `Write the price of one, and how many are in stock. Below ${threshold}, an option is flagged as low stock.`,
    'Sold in more than one size? Press "Add another size" at the bottom.',
  ],
  finish: [
    "Read through it the way a shopper would.",
    'Press "Change" beside anything that is wrong.',
    "Search and sharing is optional: left blank, the name and description are used.",
    `Press "${send}" when it is right.`,
  ],
})[step];

/** The part of the form Quick Entry fills in, to tell whether anything was typed there since. */
const filledPart = (form: FormState, drafts: readonly OptionDraft[]) => JSON.stringify([form.name, form.category, form.productType, drafts]);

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
  // Problems with the options show once a save or the next step was tried, then update while typing.
  const [tried, setTried] = useState(false);
  // Quick Entry: the text, what it last filled in, and the form as it was when nothing was typed since.
  const [way, setWay] = useState<EntryWay>("manual");
  const [quickText, setQuickText] = useState("");
  const [quick, setQuick] = useState<QuickResult | null>(null);
  const [start, setStart] = useState(() => filledPart(form, drafts));
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [saving, setSaving] = useState(false);
  // The main photo is uploading (ImageField reports it).
  const [uploading, setUploading] = useState(false);
  const [serverError, setServerError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const galleryInput = useRef<HTMLInputElement>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  // How much of the current extra photo has been sent (100: the server is checking the file).
  const [uploadProgress, setUploadProgress] = useState(0);
  const photoRule = useUploadRule("product-image");
  const busy = uploading || uploadingPhoto;

  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const formRef = useRef<HTMLFormElement>(null);
  const missing = validate(form, needsType);
  const problems = new Set((Object.keys(missing) as Field[]).map((key) => stepOf[key]!));
  if (Object.keys(optionCheck.errors).length || optionCheck.general) problems.add("prices");
  const step = stepFromParam(params.get("step"), problems, !!product);
  const position = PRODUCT_STEPS.indexOf(step);
  const stepLabel = (name: ProductStep) => `Step ${PRODUCT_STEPS.indexOf(name) + 1} of ${PRODUCT_STEPS.length}: ${stepNames[name]}`;
  /** Opens a step. While adding, each one is a step back for the browser's Back button; a saved product's are like tabs. */
  const goTo = (next: ProductStep, forward = false) => setParams({ step: next }, { replace: !!product, state: { forward } });
  // An address that asked for a step too early (after a reload) is put right, or the form would jump there while typing.
  const asked = params.get("step");
  useEffect(() => {
    if (asked !== null && asked !== step) setParams({ step }, { replace: true });
  }, [asked, step, setParams]);
  // A step opens at its top, and focus follows it there. The first one is left as the page opened it.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    window.scrollTo({ top: 0, behavior: "instant" });
    formRef.current?.querySelector<HTMLElement>(`[data-step="${step}"]`)?.focus({ preventScroll: true });
  }, [step]);
  // After a check that found something, go to the first field it marked.
  const [checks, setChecks] = useState(0);
  useEffect(() => {
    const field = checks ? formRef.current?.querySelector<HTMLElement>('[data-step]:not([hidden]) [aria-invalid="true"]') : null;
    // A question with buttons can't be focused itself, so its first answer is.
    (field?.querySelector("input") ?? field)?.focus();
  }, [checks, step]);

  const send = product ? "Update product" : "Save product";
  // Each category as a card with its photo (its own picture, else its newest product's).
  const photos = new Map([...(categories.data?.categories ?? []).map((category) => [category.slug, category.image || category.cover] as const),
    ...(categories.data?.unlisted ?? []).map((category) => [category.slug, category.cover] as const)]);
  const kinds = categories.options.map((option) => ({ ...option, photo: photos.get(option.value) ?? "" }));
  const categoryMissing = !!form.category && !categories.options.some((option) => option.value === form.category);
  const sounds = suggestedType(form.name, form.productType, catalogue.types);
  const kindText = [type?.name, form.category && categories.nameOf(form.category)].filter(Boolean).join(", in ");
  // What is typed, as a product, for the summary on the last step.
  const onSale = drafts.filter((draft) => draft.isActive);
  const typed = onSale.map((draft) => ({ _id: draft.key, label: shownLabel(draft, units, type), sellingUnit: draft.sellingUnit, price: Number(draft.price), stock: Math.max(0, Number(draft.stock) || 0) }));
  const prices = onSale.filter((draft) => draft.price.trim() && Number.isFinite(Number(draft.price))).map((draft) => Number(draft.price));
  const lowest = Math.min(...prices), highest = Math.max(...prices);

  const set = <K extends Field>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setServerError("");
  };
  /** Another category can't keep the type, which belongs to one category. Nothing else that was typed changes. */
  const setCategory = (category: string, productType = type && categoryOf(catalogue, type) === category ? form.productType : "") => {
    set("productType", productType);
    set("category", category);
  };
  const fieldProps = (key: Field) => ({ "aria-invalid": !!errors[key] || undefined, "aria-describedby": errors[key] ? `${key}-error` : undefined });
  const fieldError = (key: Field) => errors[key] ? <span id={`${key}-error`} className={ui.hint} role="alert" style={{ color: "var(--gf-danger)" }}>{errors[key]}</span> : null;

  /** Puts what Quick Entry read into the form, and opens it at the first step. The photos and description stay as they are. */
  const fillIn = (result: QuickResult) => {
    const filled = { ...form, name: result.name, category: result.category, productType: result.productType };
    setForm(filled);
    setDrafts(result.drafts);
    setStart(filledPart(filled, result.drafts));
    setQuick(result);
    setWay("manual");
    // What is still missing on this step is marked straight away; the prices are marked because of `quick`.
    const open = validate(filled, hasTypes(catalogue, filled.category));
    setErrors(Object.fromEntries(Object.entries(open).filter(([key]) => stepOf[key as Field] === "product")));
    setServerError("");
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const writing = !product && step === "product" && way === "quick";
  const summary = (about?: "prices") => quick && (
    <QuickSummary result={quick} {...(about && { about })} name={form.name} kind={kindText} drafts={drafts} units={units} type={type} onChange={() => setWay("quick")} />
  );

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

  /** Goes to the next step once this one is complete; otherwise marks what is missing. */
  const next = () => {
    if (busy) return;
    if (problems.has(step)) {
      setErrors(Object.fromEntries(Object.entries(missing).filter(([key]) => stepOf[key as Field] === step)));
      setTried(step === "prices");
      setChecks((count) => count + 1);
      return;
    }
    setTried(false);
    goTo(PRODUCT_STEPS[position + 1]!, true);
  };
  /** The previous step: the browser's own step back when it leads there, so Back never goes in circles. */
  const back = () => {
    if ((location.state as { forward?: boolean } | null)?.forward) navigate(-1);
    else goTo(PRODUCT_STEPS[position - 1]!);
  };

  const save = async () => {
    if (saving || busy) return;
    setErrors(missing);
    setTried(true);
    if (problems.size) {
      setServerError("Check the highlighted fields.");
      if (!problems.has(step)) goTo(firstProblem(problems));
      setChecks((count) => count + 1);
      return;
    }
    setServerError("");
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

  // Enter in a field: a saved product saves; a new one goes to the next step, and saves on the last.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (product || step === "finish") void save();
    else next();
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

  return (
    <>
      <PageHeader
        title={product ? "Edit product" : "Add product"}
        description={product ? `Last updated ${date(product.updatedAt, true)}` : "Four short steps: the product, its photos, its sizes and prices, then a check before saving."}
        actions={<Link to="/admin/products" className={`${ui.button} ${ui.secondary}`}><ArrowLeftIcon aria-hidden="true" /> Back to products</Link>}
      />

      {!product && step === "product" && (
        <div className={steps.before}>
          {/* Once filled in, "Change my text" leads back to the box. */}
          {(writing || !quick) && <EntryChoice way={way} onChange={setWay} />}
          {writing && (
            <div className={steps.section}><StepLayout guide={quickGuide}>
              <QuickEntry text={quickText} onText={setQuickText} catalogue={catalogue} units={units} categories={categories.options.map((option) => option.value)}
                filled={filledPart(form, drafts) !== start} onFill={fillIn} />
            </StepLayout></div>
          )}
          {!writing && summary()}
        </div>
      )}

      <form ref={formRef} onSubmit={submit} noValidate className={steps.form} hidden={writing}>
        <ProductSteps current={step} problems={problems} saved={!!product} onGo={goTo} />
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <fieldset disabled={saving} className={steps.fields}>
          <section className={steps.section} data-step="product" tabIndex={-1} aria-label={stepLabel("product")} hidden={step !== "product"}><StepLayout guide={adminGuide("product", send, threshold)}>
            <Panel title="What is the product?">
              <div className={steps.questions}>
                <div className={ui.field}>
                  <label className={ui.label} htmlFor="product-name">Product name</label>
                  <span className={ui.hint}>Use the name shoppers look for.</span>
                  <input id="product-name" className={ui.input} maxLength={120} value={form.name} onChange={(event) => set("name", event.target.value)} placeholder="e.g. Local rice, Kontomire, Eggs" {...fieldProps("name")} />
                  {fieldError("name")}
                  <TypeSuggestion catalogue={catalogue} name={form.name} value={form.productType} categories={categories.data?.categories ?? []} onUse={setCategory} />
                </div>
                <div className={ui.field}>
                  <span className={ui.label} id="product-category-label">Category</span>
                  {fieldError("category") || <span className={ui.hint}>Tap the group it belongs to. Missing one? <Link to="/admin/categories" className={styles.textLink}>Manage categories</Link></span>}
                  <Choices control={{ id: "product-category", ...fieldProps("category") }} value={form.category} cards
                    empty={categories.error ? "Categories couldn't load." : "Loading categories…"} onChange={(category) => setCategory(category)}
                    groups={[{ choices: [...(categoryMissing ? [{ value: form.category, label: categories.nameOf(form.category), photo: "" }] : []), ...kinds] }]} />
                  {categories.error && <span><button type="button" className={styles.textLink} onClick={categories.reload}>Try again</button></span>}
                </div>
                <ProductTypePicker catalogue={catalogue} category={form.category} value={form.productType} onChange={(code) => set("productType", code)} required={needsType} error={errors.productType} />
              </div>
            </Panel>
          </StepLayout></section>

          <section className={steps.section} data-step="photo" tabIndex={-1} aria-label={stepLabel("photo")} hidden={step !== "photo"}><StepLayout guide={adminGuide("photo", send, threshold)}>
            <div className={steps.pair}>
              <Panel title="Photos" description="A clear, bright photo sells best. The main photo shows on the product card; the others show under it on the product page.">
                <div className={steps.questions}>
                  <ImageField label="Main photo" value={form.image} onChange={(url) => set("image", url)} recommended={{ width: 800, height: 800 }}
                    error={errors.image} onBusy={setUploading} uploadedHint="Save the product to use it." addressShown category="product-image" folder="products" />
                  <div className={ui.field}>
                    <span className={ui.label} id="gallery-label">More photos {optional}</span>
                    <span className={ui.hint}>Up to {MAX_GALLERY_PHOTOS}, shown as small pictures under the main photo.</span>
                    <div className={styles.galleryGrid} role="group" aria-labelledby="gallery-label">
                      {form.gallery.map((photo, index) => (
                        <div key={photo} className={styles.galleryTile}>
                          <img src={photo} alt={`Extra photo ${index + 1}`} />
                          <button type="button" onClick={() => removePhoto(photo)} aria-label={`Remove photo ${index + 1}`}><XIcon aria-hidden="true" /></button>
                        </div>
                      ))}
                      {form.gallery.length < MAX_GALLERY_PHOTOS && (
                        <button type="button" className={styles.galleryAdd} onClick={() => galleryInput.current?.click()} disabled={uploadingPhoto}>
                          <span>{uploadingPhoto ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <PlusIcon aria-hidden="true" />}{uploadingPhoto ? uploadStage(uploadProgress) : "Add photo"}</span>
                        </button>
                      )}
                    </div>
                    <input ref={galleryInput} type="file" accept={acceptOf(photoRule)} className={styles.fileInput} onChange={uploadPhoto} tabIndex={-1} aria-hidden="true" />
                  </div>
                </div>
              </Panel>
              <Panel title="Description" description="What shoppers read before they buy.">
                <div className={steps.questions}>
                  <div className={ui.field}>
                    <label className={ui.label} htmlFor="product-description">Tell shoppers about it {optional}</label>
                    <textarea id="product-description" className={ui.textarea} maxLength={1000} value={form.description} onChange={(event) => set("description", event.target.value)}
                      placeholder="e.g. Creamy and delicious, perfect for pizzas and sandwiches, rich in calcium" {...fieldProps("description")} />
                    {fieldError("description") || <span className={ui.hint}>Separate key benefits with commas. {form.description.length}/1000</span>}
                  </div>
                  <div className={ui.field}>
                    <label className={ui.label} htmlFor="product-storage">How to store it {optional}</label>
                    <textarea id="product-storage" className={ui.textarea} maxLength={600} value={form.storage} onChange={(event) => set("storage", event.target.value)}
                      placeholder="e.g. Keep refrigerated at 1–4°C. Once opened, use within 3 days." />
                    <span className={ui.hint}>Shown under "Storage instructions" on the product page. Leave blank to hide it. {form.storage.length}/600</span>
                  </div>
                  <label className={ui.switchRow}>
                    <span className={ui.cellStack}><span className={ui.cellPrimary}>Certified organic</span><span className={ui.cellSecondary}>Shows the organic label, and the product under the organic filter.</span></span>
                    <input type="checkbox" role="switch" className={ui.switch} checked={form.isOrganic} onChange={(event) => set("isOrganic", event.target.checked)} />
                  </label>
                </div>
              </Panel>
            </div>
          </StepLayout></section>

          <section className={steps.section} data-step="prices" tabIndex={-1} aria-label={stepLabel("prices")} hidden={step !== "prices"}><StepLayout guide={adminGuide("prices", send, threshold)}>
            {summary("prices")}
            <Panel title="Sizes and prices" description="Fill in one box for each size it is sold in. Each has its own price and stock.">
              <SellingOptionsEditor drafts={drafts} units={units} rules={rules} errors={tried || quick ? optionCheck.errors : {}} general={tried ? optionCheck.general : undefined}
                threshold={threshold} onChange={(change) => { setDrafts(change); setServerError(""); }} />
            </Panel>
          </StepLayout></section>

          <section className={steps.section} data-step="finish" tabIndex={-1} aria-label={stepLabel("finish")} hidden={step !== "finish"}><StepLayout guide={adminGuide("finish", send, threshold)}>
            {sounds && type && <Notice tone="warning">The name sounds like <strong>{sounds.name}</strong>, but the product type is <strong>{type.name}</strong>. If that's wrong, press "Change" beside Product.</Notice>}
            <Panel title="Check and save" description="This is what will be saved. Change anything that isn't right.">
              <ProductSummary name={form.name.trim()} kind={kindText} image={form.image.trim()}
                description={form.description.trim()} storage={form.storage.trim()} isOrganic={form.isOrganic} onGo={goTo}
                options={drafts.map((draft) => ({ key: draft.key, label: shownLabel(draft, units, type), price: Number(draft.price), stock: Number(draft.stock), availability: draft.availability, isActive: draft.isActive }))} />
            </Panel>
            <div className={steps.pair}>
              <Panel title="Search and sharing" description="How this product appears on Google and in shared links.">
                <SeoFields title={form.seoTitle} description={form.seoDescription} onTitle={(value) => set("seoTitle", value)} onDescription={(value) => set("seoDescription", value)}
                  name={form.name} fallbackDescription={form.description} path={product?.slug ? `/products/${product.slug}` : "/products/…"} disabled={saving} />
              </Panel>
              <Panel title="At a glance">
                <dl className={styles.summaryList}>
                  <div><dt>Selling price</dt><dd>{!prices.length ? "–" : lowest === highest ? money(lowest) : `${money(lowest)} to ${money(highest)}`}</dd></div>
                  <div><dt>Options on sale</dt><dd>{onSale.length}</dd></div>
                  <div><dt>Availability</dt><dd>{typed.length ? <OptionsStockBadge threshold={threshold} product={{ _id: "typed", unit: "", price: 0, stock: typed.reduce((sum, option) => sum + option.stock, 0), variants: typed }} /> : "–"}</dd></div>
                  <div><dt>More photos</dt><dd>{form.gallery.length}</dd></div>
                  {product && <div><dt>Rating</dt><dd>{product.rating.toFixed(1)} ({product.reviewCount} reviews)</dd></div>}
                </dl>
              </Panel>
            </div>
          </StepLayout></section>
        </fieldset>

        <div className={styles.actionBar}>
          {product && (
            <button type="button" className={`${ui.button} ${ui.dangerOutline}`} onClick={() => setConfirmDelete(true)} disabled={saving}>
              <Trash2Icon aria-hidden="true" /> Delete
            </button>
          )}
          <div className={styles.actionBarEnd}>
            <Link to="/admin/products" className={`${ui.button} ${ui.secondary}`}>Cancel</Link>
            {!product && position > 0 && <button key="back" type="button" className={`${ui.button} ${ui.secondary}`} onClick={back}><ArrowLeftIcon aria-hidden="true" /> Back</button>}
            {/* Keys keep Next apart from Save, which takes its place: one press never does both. */}
            {!product && step !== "finish" ? (
              <button key="next" type="submit" className={`${ui.button} ${ui.primary}`} disabled={busy}>{busy ? "Uploading photo…" : <>Next: {stepNames[PRODUCT_STEPS[position + 1]!]} <ArrowRightIcon aria-hidden="true" /></>}</button>
            ) : (
              <button key="save" type="submit" className={`${ui.button} ${ui.primary}`} disabled={saving || busy}>
                {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />}
                {saving ? "Saving…" : send}
              </button>
            )}
          </div>
        </div>
      </form>

      <ConfirmDialog open={confirmDelete} busy={deleting} onClose={() => setConfirmDelete(false)} onConfirm={remove}
        title="Delete product?" confirmLabel="Delete product"
        message={<><strong>{product?.name}</strong> will be removed from the store permanently. To stop selling it for now, set its stock to 0 instead.</>} />
    </>
  );
}
