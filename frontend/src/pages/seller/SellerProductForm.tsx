/**
 * Seller add / edit listing page (Phase 9), at /seller/:slug/products/new and /seller/:slug/products/:id.
 *
 * Four short steps, one on screen at a time (lib/productSteps.ts): the product, its photo and description, its sizes and
 * prices, and a check before sending. A new product's steps open one after the other; a saved product opens at any step
 * and can be saved from all of them. Every step stays in the page while hidden, so going back loses nothing.
 *
 * The page is as wide as the workspace. Every question shows all of its answers as buttons (Choices), and each step says
 * what to do (StepLayout); nothing has to be opened first.
 *
 * Quick Entry (new products only): the seller writes about the product in their own words, and QuickEntry fills in the name,
 * category, type and selling options of this same form. Nothing is sent or saved by it; the steps are checked as always.
 *
 * Fields: name, description (optional), storage, category (the store's active categories), product type (ProductTypePicker, suggested
 * from the name; a new listing needs one, a listing from before types existed can stay without), the selling options (SellingOptionsEditor:
 * each with its unit, size, price, optional original price, stock and SKU), organic label, main photo (upload or URL) and publication (draft or published;
 * an archived listing can be restored to draft). Shows the listing's review state and explains which edits send it
 * back to GreenFarm for review. The admin product form (pages/admin/AdminProductForm.tsx) reuses these steps, so both look the same.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: catalog:read; the Add product entry needs catalog:write).
 * State: way and quickText (Quick Entry), quick (what it last filled in, whose missing fields are marked at once), start (the form as it was
 * when nothing was typed since, to ask before replacing anything), the step (in the address, ?step=), form (strings while typing), drafts (the selling options), errors, serverError, saving, uploading, confirmArchive, archiving.
 * Hooks: useSellerWorkspace, useResource (the listing when editing), useSellingUnits, useProductTypes, useStoreCategories, useParams,
 * useNavigate. Only changed options are sent, and their stock only when it was edited (utils/optionForm.ts): if an
 * order changed it meanwhile, the save is refused and the form shows the new figure.
 * API: GET/POST/PATCH/DELETE /api/vendors/:slug/products[/:id], POST /api/vendors/:slug/uploads/product-image.
 * States: loading, not found (another business's or a deleted ID gives 404), read-only (no catalog:write, or the
 * business can't sell yet), validation errors next to fields, server errors above the form.
 *
 * Security: the server assigns the owner from the membership, checks catalog:write and selling eligibility, and
 * validates every field. Nothing here sends a vendor ID; an ID in the address only finds this business's listing.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArchiveIcon, ArrowLeftIcon, ArrowRightIcon, LoaderCircleIcon, PackageSearchIcon, SaveIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Badge from "../../components/admin/Badge";
import { ConfirmDialog } from "../../components/admin/Modal";
import { EmptyState, ErrorState, LoadingState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../components/toast/toast";
import { useResource } from "../../hooks/useResource";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { useSellingUnits } from "../../hooks/useSellingUnits";
import { useProductTypes } from "../../hooks/useProductTypes";
import Choices from "../../components/admin/Choices";
import QuickEntry, { EntryChoice, QuickSummary, type EntryWay } from "../../components/admin/QuickEntry";
import type { QuickResult } from "../../utils/quickEntry";
import { optional } from "../../components/admin/optionField";
import ProductTypePicker, { TypeSuggestion } from "../../components/admin/ProductTypePicker";
import { activeCategories } from "../../utils/categoryPhotos";
import { categoryOf, hasTypes, suggestedType, type ProductCatalogue } from "../../utils/productTypes";
import SellingOptionsEditor from "../../components/admin/SellingOptionsEditor";
import { ApiError } from "../../frontApisRoute/client";
import { blankOption, checkOptions, draftOf, optionInputs, shownLabel, withFreshStock, type OptionDraft, type SellingUnit } from "../../utils/optionForm";
import { optionsOf } from "../../utils/sellingOptions";
import { sellerApi, type SellerProduct, type SellerProductInput } from "../../frontApisRoute/vendors";
import { earningsApi } from "../../frontApisRoute/earnings";
import { commissionRate, nextCommission, percentText, split } from "../../utils/commission";
import ImageField from "../admin/settings/ImageField";
import pages from "../admin/pages.module.css";
import { date, money } from "../admin/lib/format";
import { listingState } from "./lib/listings";
import { sellerReady } from "./lib/navigation";
import { firstProblem, PRODUCT_STEPS, quickGuide, stepFromParam, stepGuide, stepNames, type ProductStep } from "./lib/productSteps";
import ProductSteps, { ProductSummary, StepLayout } from "./ProductSteps";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";
import steps from "./ProductSteps.module.css";

interface FormState {
  name: string; description: string; storage: string; category: string; productType: string; image: string; isOrganic: boolean; publicationStatus: SellerProductInput["publicationStatus"];
}
type Field = keyof FormState;

const blank: FormState = {
  name: "", description: "", storage: "", category: "", productType: "", image: "", isOrganic: false, publicationStatus: "draft",
};

function formFor(product: SellerProduct): FormState {
  return {
    name: product.name, description: product.description, storage: product.storage ?? "", category: product.category, productType: product.productType ?? "",
    image: product.image, isOrganic: !!product.isOrganic, publicationStatus: product.publicationStatus ?? "published",
  };
}

/** Which step each field is on; the selling options are on "prices". */
const stepOf: Partial<Record<Field, ProductStep>> = { name: "product", category: "product", productType: "product", image: "photo" };

/** Checks the form like the server does, so most mistakes show next to their field before saving. */
function validate(form: FormState, needsType: boolean) {
  const errors: Partial<Record<Field, string>> = {};
  if (!form.name.trim()) errors.name = "Enter the product name.";
  if (!form.category) errors.category = "Tap a category.";
  else if (needsType && !form.productType) errors.productType = 'Tap what kind of product this is. If it isn\'t here, tap "Something else".';
  if (!form.image.trim()) errors.image = "Add a photo.";
  return errors;
}

export default function SellerProductForm() {
  const { seller, path } = useSellerWorkspace();
  const { id } = useParams();
  const editing = id !== undefined && id !== "new";
  // Scoped to the listing, so editing another listing never opens with this one's form.
  const listing = useResource(editing ? `seller-product:${seller.slug}:${id}` : null, () => sellerApi.product(seller.slug, id!), editing ? `${seller.slug}:${id}` : null);
  // The options need the selling units and product types, so the form waits for all of them.
  const { units, error: unitsError, reload: reloadUnits } = useSellingUnits();
  const { catalogue, error: typesError, reload: reloadTypes } = useProductTypes();
  if (unitsError) return <ErrorState message={unitsError} onRetry={reloadUnits} />;
  if (typesError) return <ErrorState message={typesError} onRetry={reloadTypes} />;
  if (units && catalogue && !editing) return <ListingForm key="new" units={units} catalogue={catalogue} />;
  if (units && catalogue && listing.data) return <ListingForm key={listing.data.product._id} units={units} catalogue={catalogue} product={listing.data.product} onChanged={listing.reload} />;
  if (listing.errorStatus === 404 || listing.errorStatus === 400)
    return <EmptyState icon={PackageSearchIcon} title="Listing not found" text="It may belong to another business, or the address is wrong."
      action={<Link to={path("products")} className={`${ui.button} ${ui.secondary}`}>Back to products</Link>} />;
  if (listing.error) return <ErrorState message={listing.error} onRetry={listing.reload} />;
  return <LoadingState label="Loading listing" />;
}

/** The part of the form Quick Entry fills in, to tell whether the seller typed anything there since. */
const filledPart = (form: FormState, drafts: readonly OptionDraft[]) => JSON.stringify([form.name, form.category, form.productType, drafts]);

/** The form itself. Props: units (the selling units), catalogue (subcategories and product types), product (absent when adding), onChanged (reload after archiving or restoring). */
function ListingForm({ units, catalogue, product, onChanged }: { units: SellingUnit[]; catalogue: ProductCatalogue; product?: SellerProduct; onChanged?: () => void }) {
  const { seller, path } = useSellerWorkspace();
  const navigate = useNavigate();
  const categories = useStoreCategories();
  const [form, setForm] = useState<FormState>(product ? formFor(product) : blank);
  // The product's type decides the units and sizes offered. Changing it holds every option to the new one.
  const type = catalogue.types.find(entry => entry.code === form.productType) ?? null;
  const rules = { type, changed: form.productType !== (product?.productType ?? "") };
  // A product from before types existed may stay without one; a type that was set is never left empty.
  const needsType = hasTypes(catalogue, form.category) && (!product || !!product.productType);
  const [drafts, setDrafts] = useState(() => product ? optionsOf(product).map(option => draftOf(option, units, type)) : [blankOption("new-1")]);
  // Problems with the options show once a save was tried, then update while typing.
  const [tried, setTried] = useState(false);
  const [way, setWay] = useState<EntryWay>("manual");
  const [quickText, setQuickText] = useState("");
  const [quick, setQuick] = useState<QuickResult | null>(null);
  const [start, setStart] = useState(() => filledPart(form, drafts));
  const optionCheck = checkOptions(drafts, units, rules);
  const { data: figures } = useResource(`seller-product-stats:${seller.slug}`, () => sellerApi.productStats(seller.slug));
  // Helps only: without it the line about what the seller keeps isn't shown, and the form works as before.
  const { data: commission } = useResource(`seller-commission:${seller.slug}:${product?._id ?? "new"}`, () => earningsApi.commission(seller.slug, product?._id));
  const receives = (price: number, size: string | null) => {
    if (!commission?.startsAt) return null;
    const rate = commissionRate(commission, form.category, size), next = nextCommission(commission, form.category, size);
    const from = (day: string, percent: number) => `From ${date(day)} you will receive ${money(split(price, percent).receive)}. GreenFarm will keep ${percentText(percent)}.`;
    return [
      rate ? commission.on ? `You will receive ${money(split(price, rate).receive)}. GreenFarm keeps ${percentText(rate)}.` : from(commission.startsAt, rate) : "",
      next ? from(next.from, next.rate) : "",
    ].filter(Boolean).join(" ") || null;
  };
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
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const formRef = useRef<HTMLFormElement>(null);
  const missing = validate(form, needsType);
  const problems = new Set((Object.keys(missing) as Field[]).map(key => stepOf[key]!));
  if (Object.keys(optionCheck.errors).length || optionCheck.general) problems.add("prices");
  const step = stepFromParam(params.get("step"), problems, !!product);
  const position = PRODUCT_STEPS.indexOf(step);
  const stepLabel = (name: ProductStep) => `Step ${PRODUCT_STEPS.indexOf(name) + 1} of ${PRODUCT_STEPS.length}: ${stepNames[name]}`;
  /** Opens a step. While adding, each one is a step back for the phone's Back button; a saved product's are like tabs. */
  const goTo = (next: ProductStep, forward = false) => setParams({ step: next }, { replace: !!product, state: { forward } });
  // An address that asked for a step too early (after a reload) is put right, or the form would jump there while typing.
  const asked = params.get("step");
  useEffect(() => {
    if (asked !== null && asked !== step) setParams({ step }, { replace: true });
  }, [asked, step, setParams]);
  // A step opens at its top, and focus follows it there. The first one is left as the page opened it.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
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
  const kinds = activeCategories(categories.data?.categories).map(({ slug, name, photo }) => ({ value: slug, label: name, photo }));
  const sounds = suggestedType(form.name, form.productType, catalogue.types);
  const guide = (name: ProductStep) => stepGuide(name, product ? "Save changes" : trusted ? "Publish" : "Publish for review");
  const categoryMissing = !!form.category && !categories.categories.some(category => category.slug === form.category);

  const set = <K extends Field>(key: K, value: FormState[K]) => {
    setForm(current => ({ ...current, [key]: value }));
    setErrors(current => ({ ...current, [key]: undefined }));
    setServerError("");
  };
  /** Another category can't keep the type, which belongs to one category. Nothing else that was typed changes. */
  const setCategory = (category: string, productType = type && categoryOf(catalogue, type) === category ? form.productType : "") => {
    set("productType", productType);
    set("category", category);
  };
  const fieldProps = (key: Field) => ({ "aria-invalid": !!errors[key] || undefined, "aria-describedby": errors[key] ? `${key}-error` : undefined });
  const fieldError = (key: Field) => errors[key] ? <span id={`${key}-error`} className={ui.hint} role="alert" style={{ color: "var(--gf-danger)" }}>{errors[key]}</span> : null;

  /** Puts what Quick Entry read into the form, and opens it at the first step. The photo and description stay as they are. */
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
  const writing = !product && canWrite && step === "product" && way === "quick";
  const kindText = [type?.name, form.category && categories.nameOf(form.category)].filter(Boolean).join(", in ");
  const summary = (about?: "prices") => quick && (
    <QuickSummary result={quick} {...(about && { about })} name={form.name} kind={kindText} drafts={drafts} units={units} type={type} onChange={() => setWay("quick")} />
  );

  /** Goes to the next step once this one is complete; otherwise marks what is missing. */
  const next = () => {
    if (uploading) return;
    if (problems.has(step)) {
      setErrors(Object.fromEntries(Object.entries(missing).filter(([key]) => stepOf[key as Field] === step)));
      setTried(step === "prices");
      setChecks(count => count + 1);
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

  /** Saves the listing. publish chooses the publication on create; editing keeps the chosen visibility. */
  const save = async (publish?: boolean) => {
    if (saving || uploading || !canWrite) return;
    setErrors(missing);
    setTried(true);
    if (problems.size) {
      setServerError("Check the highlighted fields.");
      if (!problems.has(step)) goTo(firstProblem(problems));
      setChecks(count => count + 1);
      return;
    }
    setSaving(true);
    setServerError("");
    const variants = optionInputs(drafts, units, type);
    const input: SellerProductInput = {
      name: form.name.trim(), description: form.description.trim(), storage: form.storage.trim(), category: form.category,
      image: form.image.trim(), isOrganic: form.isOrganic, ...(variants.length && { variants }),
      ...(form.productType && rules.changed && { productType: form.productType }),
      publicationStatus: product ? form.publicationStatus : publish ? "published" : "draft",
    };
    try {
      const result = product ? await sellerApi.updateProduct(seller.slug, product._id, input) : await sellerApi.createProduct(seller.slug, input);
      const { label } = listingState(result.product, trusted);
      toast.success(product ? `${result.product.name} saved · ${label}` : `${result.product.name} added · ${label}`);
      navigate(path("products"));
    } catch (failure) {
      // Stock sold or changed since the form opened: show the new figures beside what was typed.
      if (product && failure instanceof ApiError && failure.currentStock !== undefined) {
        const fresh = await sellerApi.product(seller.slug, product._id).catch(() => null);
        if (fresh) setDrafts(current => withFreshStock(current, optionsOf(fresh.product)));
      }
      setServerError(errorMessage(failure, "Unable to save the listing"));
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (product) void save();
    else if (step !== "finish") next();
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
      <PageHeader title={product ? "Edit product" : "Add product"}
        description={product?.updatedAt ? `Last updated ${date(product.updatedAt, true)}` : trusted
          ? "Four short steps. As a trusted seller, your products go live as soon as you publish them."
          : "Four short steps. GreenFarm looks at new products before they go live."}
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

      {!product && canWrite && step === "product" && (
        <div className={steps.before}>
          {/* Once filled in, "Change my text" leads back to the box. */}
          {(writing || !quick) && <EntryChoice way={way} onChange={setWay} />}
          {writing && (
            <div className={steps.section}><StepLayout guide={quickGuide}>
              <QuickEntry text={quickText} onText={setQuickText} catalogue={catalogue} units={units} categories={kinds.map(kind => kind.value)}
                filled={filledPart(form, drafts) !== start} onFill={fillIn} />
            </StepLayout></div>
          )}
          {!writing && summary()}
        </div>
      )}

      <form ref={formRef} onSubmit={submit} noValidate className={steps.form} hidden={writing}>
        <ProductSteps current={step} problems={problems} saved={!!product} onGo={goTo} />
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <fieldset disabled={!canWrite || locked} className={steps.fields}>
          <section className={steps.section} data-step="product" tabIndex={-1} aria-label={stepLabel("product")} hidden={step !== "product"}><StepLayout guide={guide("product")}>
            <Panel title="What are you selling?">
              <div className={steps.questions}>
                <div className={ui.field}>
                  <label className={ui.label} htmlFor="listing-name">Product name</label>
                  <span className={ui.hint}>Use the name shoppers look for.</span>
                  <input id="listing-name" className={ui.input} maxLength={120} value={form.name} onChange={event => set("name", event.target.value)} placeholder="e.g. Local rice, Kontomire, Eggs" {...fieldProps("name")} />
                  {fieldError("name")}
                  <TypeSuggestion catalogue={catalogue} name={form.name} value={form.productType} categories={categories.categories} onUse={setCategory} />
                </div>
                  <div className={ui.field}>
                    <span className={ui.label} id="listing-category-label">Category</span>
                    {fieldError("category") || <span className={ui.hint}>Tap the group it belongs to.</span>}
                    <Choices control={{ id: "listing-category", ...fieldProps("category") }} value={form.category} cards
                      empty={categories.error ? "Categories couldn't load." : "Loading categories…"} onChange={category => setCategory(category)}
                      groups={[{ choices: [...(categoryMissing ? [{ value: form.category, label: categories.nameOf(form.category), photo: "" }] : []), ...kinds] }]} />
                    {categories.error && <span><button type="button" className={pages.textLink} onClick={categories.reload}>Try again</button></span>}
                  </div>
                  <ProductTypePicker catalogue={catalogue} category={form.category} value={form.productType} onChange={code => set("productType", code)} required={needsType} error={errors.productType} />
              </div>
            </Panel>
          </StepLayout></section>

          <section className={steps.section} data-step="photo" tabIndex={-1} aria-label={stepLabel("photo")} hidden={step !== "photo"}><StepLayout guide={guide("photo")}>
            <div className={steps.pair}>
            <Panel title="Photo" description="A clear, bright photo sells best. GreenFarm checks every photo and removes hidden details such as location.">
              <ImageField label="Main photo" value={form.image} onChange={url => set("image", url)} recommended={{ width: 800, height: 800 }}
                error={errors.image} onBusy={setUploading} uploadedHint="Save the listing to use it." addressShown
                category="product-image" upload={(file, onProgress) => sellerApi.uploadImage(seller.slug, "product", file, onProgress)} />
            </Panel>
            <Panel title="Description" description="What shoppers read before they buy.">
              <div className={steps.questions}>
                <div className={ui.field}>
                  <label className={ui.label} htmlFor="listing-description">Tell shoppers about it {optional}</label>
                  <textarea id="listing-description" className={ui.textarea} maxLength={1000} value={form.description} onChange={event => set("description", event.target.value)} placeholder="e.g. Fresh from our farm in Techiman, cleaned and ready to cook." {...fieldProps("description")} />
                  {fieldError("description") || <span className={ui.hint}>{form.description.length}/1000</span>}
                </div>
                    <div className={ui.field}>
                      <label className={ui.label} htmlFor="listing-storage">How to store it {optional}</label>
                      <textarea id="listing-storage" className={ui.textarea} maxLength={600} value={form.storage} onChange={event => set("storage", event.target.value)} placeholder="e.g. Keep in a cool, dry place." />
                    </div>
                    <label className={ui.switchRow}>
                      <span className={ui.cellStack}><span className={ui.cellPrimary}>Certified organic</span><span className={ui.cellSecondary}>Turn this on only if you have a certificate. Shoppers see an organic label.</span></span>
                      <input type="checkbox" role="switch" className={ui.switch} checked={form.isOrganic} onChange={event => set("isOrganic", event.target.checked)} />
                    </label>
              </div>
            </Panel>
            </div>
          </StepLayout></section>

          <section className={steps.section} data-step="prices" tabIndex={-1} aria-label={stepLabel("prices")} hidden={step !== "prices"}><StepLayout guide={guide("prices")}>
            {summary("prices")}
            <Panel title="Sizes and prices" description="Fill in one box for each size you sell.">
              <SellingOptionsEditor drafts={drafts} units={units} rules={rules} errors={tried || quick ? optionCheck.errors : {}} general={tried ? optionCheck.general : undefined}
                receives={receives} threshold={figures?.stats.lowStockBelow ?? 10} onChange={change => { setDrafts(change); setServerError(""); }} />
            </Panel>
          </StepLayout></section>

          <section className={steps.section} data-step="finish" tabIndex={-1} aria-label={stepLabel("finish")} hidden={step !== "finish"}><StepLayout guide={guide("finish")}>
            {sounds && type && <Notice tone="warning">The name sounds like <strong>{sounds.name}</strong>, but the product type is <strong>{type.name}</strong>. If that's wrong, press "Change" beside Product.</Notice>}
            <Panel title={product ? "Check and save" : trusted ? "Check and publish" : "Check and send"} description="This is what will be saved. Change anything that isn't right.">
              <ProductSummary name={form.name.trim()} kind={kindText} image={form.image.trim()}
                description={form.description.trim()} storage={form.storage.trim()} isOrganic={form.isOrganic} onGo={goTo}
                options={drafts.map(draft => ({ key: draft.key, label: shownLabel(draft, units, type), price: Number(draft.price), stock: Number(draft.stock), availability: draft.availability, isActive: draft.isActive }))} />
            </Panel>
            <Panel title={product ? "Visibility" : "What happens next"}>
              <div className={pages.stack16}>
                {state && <div className={pages.inlineStatus}><span className={ui.hint}>Now</span><Badge tone={state.tone}>{state.label}</Badge></div>}
                {state && <p className={ui.hint} style={{ margin: 0 }}>{state.explanation}</p>}
                {product && !locked && (
                  <div className={ui.field}>
                    <span className={ui.label} id="listing-visibility-label">After saving</span>
                    <Choices control={{ id: "listing-visibility" }} value={form.publicationStatus} cards empty="Choose one" onChange={value => set("publicationStatus", value as FormState["publicationStatus"])}
                      groups={[{ choices: [{ value: "published", label: "Published", hint: "Shoppers can see it once it is approved." }, { value: "draft", label: "Draft", hint: "Hidden from shoppers." }] }]} />
                  </div>
                )}
                {product && !locked && <span className={ui.hint}>{trusted
                  ? "As a trusted seller, your changes go live without a new review."
                  : "Changing the name, description, storage, category, product type, photo or organic label, adding a selling option, or changing an option's name, unit or size sends the listing back to GreenFarm for review."}</span>}
                {!product && <span className={ui.hint}>{trusted
                  ? "Publish to put it in the store straight away, or save a draft to finish later."
                  : "Publish to send it to GreenFarm for review, or save a draft to finish later."}</span>}
              </div>
            </Panel>
          </StepLayout></section>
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
              ) : step !== "finish" ? (
                <>
                  {position > 0 && <button key="back" type="button" className={`${ui.button} ${ui.secondary}`} onClick={back}><ArrowLeftIcon aria-hidden="true" /> Back</button>}
                  {/* Keys keep this button apart from Publish, which takes its place: one press never does both. */}
                  <button key="next" type="submit" className={`${ui.button} ${ui.primary}`} disabled={uploading}>{uploading ? "Uploading photo…" : <>Next: {stepNames[PRODUCT_STEPS[position + 1]!]} <ArrowRightIcon aria-hidden="true" /></>}</button>
                </>
              ) : (
                <>
                  <button key="draft" type="button" className={`${ui.button} ${ui.secondary}`} disabled={saving || uploading} onClick={() => void save(false)}>Save as draft</button>
                  <button key="publish" type="button" className={`${ui.button} ${ui.primary}`} disabled={saving || uploading} onClick={() => void save(true)}>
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
