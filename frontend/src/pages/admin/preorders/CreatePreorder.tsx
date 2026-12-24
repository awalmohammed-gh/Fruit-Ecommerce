/**
 * CreatePreorder: opens a GreenFarm product for pre-orders without leaving the page. Module: pages/admin/preorders.
 * Parent: AdminPreorders.tsx (only for staff with catalog:write). Props: onClose, onCreated(name).
 *
 * First a product and its size, then the dates and numbers. It is the product form's own fields, checks and request
 * (SellingOptionsEditor PreorderFields, utils/optionForm.ts, PATCH /products/:id), so the same rules hold in both
 * places, and the server checks them again. A size can only start once its stock is 0: goods that are here are sold first.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftIcon, ChevronRightIcon, LoaderCircleIcon, PlusIcon, SearchIcon } from "lucide-react";
import { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import { fieldsFor } from "../../../components/admin/optionField";
import { PreorderFields } from "../../../components/admin/SellingOptionsEditor";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import Thumb from "../../../components/admin/Thumb";
import { productsApi, type AdminProduct } from "../../../frontApisRoute/products";
import { useResource } from "../../../hooks/useResource";
import { useSellingUnits } from "../../../hooks/useSellingUnits";
import type { ProductVariant } from "../../../types";
import { checkOptions, draftOf, optionInputs, type OptionDraft, type OptionErrors, type SellingUnit } from "../../../utils/optionForm";
import { optionsOf } from "../../../utils/sellingOptions";
import { money, number } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import shared from "../orders/orders.module.css";
import styles from "./preorders.module.css";

/** Why a size can't start a pre-order now; nothing when it can. */
function blocked(option: ProductVariant) {
  if (option.availability === "pre-order") return "On pre-order already";
  if (option.isActive === false) return "Switched off";
  return option.stock > 0 ? `${number(option.stock)} in stock: sell these first` : "";
}

/** GreenFarm's products: those out of stock first, since they can start right away. A search looks through all of them. */
function ProductList({ onChoose }: { onChoose: (product: AdminProduct) => void }) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const list = useResource(`preorder-products:${q}`, () => productsApi.listManaged(q ? { q, limit: 8 } : { stock: "out", limit: 8 }));
  const products = list.data?.products;
  return (
    <>
      <form className={shared.find} onSubmit={(event) => { event.preventDefault(); setQ(text.trim()); }}>
        <input type="search" className={ui.input} aria-label="Search GreenFarm's products" placeholder="Search GreenFarm's products" value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit" className={`${ui.button} ${ui.secondary}`}><SearchIcon aria-hidden="true" /> Search</button>
      </form>
      <h3 className={styles.listTitle}>{q ? `Results for “${q}”` : "Out of stock, ready for pre-orders"}</h3>
      {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : !products ? <LoadingState label="Loading products" /> : products.length ? (
        <ul className={styles.pickList}>
          {products.map((product) => {
            const options = optionsOf(product), ready = options.some((option) => !blocked(option));
            return (
              <li key={product._id}>
                <button type="button" onClick={() => onChoose(product)}>
                  <Thumb src={product.image} size={44} />
                  <span><b>{product.name}</b><small>{options.length > 1 ? `${options.length} sizes` : options[0]?.label ?? product.unit}{!ready && ` · ${options.length > 1 ? "No size is out of stock" : blocked(options[0]!)}`}</small></span>
                  <ChevronRightIcon aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className={shared.say}>{q ? "No product has that name." : "Nothing is out of stock. Search for a product to see its sizes."}</p>}
      <p className={styles.newProduct}>Not in the shop yet? <Link to="/admin/products/new"><PlusIcon aria-hidden="true" /> Add a new product</Link> and choose “On pre-order” there.</p>
    </>
  );
}

const PREORDER_FIELDS = ["expectedFrom", "expectedTo", "opensAt", "closesAt", "limit", "perCustomer", "preorderPrice"] as const;

/** The dates and numbers of one size. `product` is freshly loaded, so its stock is today's. */
function TermsForm({ product, units, onBack, onClose, onCreated }: { product: AdminProduct; units: SellingUnit[]; onBack: () => void; onClose: () => void; onCreated: (name: string) => void }) {
  const options = optionsOf(product), ready = options.filter((option) => !blocked(option));
  const start = (option: ProductVariant): OptionDraft => ({ ...draftOf(option, units), availability: "pre-order" });
  const [draft, setDraft] = useState<OptionDraft | null>(() => (ready.length === 1 ? start(ready[0]!) : null));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const found = draft ? checkOptions([draft], units).errors[draft.key] ?? {} : {};
  // Anything else wrong with the size (an old product without a unit) is put right on the product's own page.
  const terms = Object.fromEntries(PREORDER_FIELDS.flatMap((key) => (found[key] ? [[key, found[key]]] : []))) as OptionErrors;
  const elsewhere = Object.keys(found).length > Object.keys(terms).length;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!draft || saving || Object.keys(found).length) return;
    setSaving(true);
    setError("");
    try {
      await productsApi.update(product._id, { variants: optionInputs([draft], units) });
      onCreated(`${product.name}, ${draft.saved?.label}`);
    } catch (failure) {
      setError(errorMessage(failure, "Unable to open this for pre-orders"));
      setSaving(false);
    }
  };
  return (
    <Modal open wide onClose={onClose} busy={saving} title="Create Pre-order" description={product.name} footer={<>
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onBack} disabled={saving}><ArrowLeftIcon aria-hidden="true" /> Another product</button>
      <button type="submit" form="create-preorder" className={`${ui.button} ${ui.primary}`} disabled={!draft || saving}>{saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Open for pre-orders</button>
    </>}>
      <form id="create-preorder" className={styles.terms} onSubmit={save} noValidate>
        <fieldset className={styles.sizes} disabled={saving}>
          <legend>Which size?</legend>
          {options.map((option) => {
            const why = blocked(option);
            return (
              <label key={option._id} data-off={why ? "" : undefined}>
                <input type="radio" name="size" checked={draft?.key === option._id} disabled={!!why} onChange={() => { setDraft(start(option)); setTried(false); setError(""); }} />
                <span><b>{option.label}</b><small>{why || money(option.price)}</small></span>
              </label>
            );
          })}
        </fieldset>
        {!ready.length && <Notice tone="info">None of its sizes can start a pre-order now. Pre-orders are for goods still to come, so a size's stock must be 0.</Notice>}
        {draft && <PreorderFields draft={draft.preorder} waiting={0} field={fieldsFor(`create-${draft.key}`, tried ? terms : {})} onSet={(fields) => setDraft({ ...draft, preorder: { ...draft.preorder, ...fields } })} />}
        {tried && elsewhere && <Notice tone="error">This size needs a correction first. <Link to={`/admin/products/${product._id}/edit?step=prices`}>Open the product</Link></Notice>}
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

export default function CreatePreorder({ onClose, onCreated }: { onClose: () => void; onCreated: (name: string) => void }) {
  const [productId, setProductId] = useState("");
  const { units, error: unitsError, reload: reloadUnits } = useSellingUnits();
  const product = useResource(productId ? `preorder-product:${productId}` : null, () => productsApi.getManaged(productId), productId || null);
  if (productId && product.data && units) return <TermsForm key={productId} product={product.data.product} units={units} onBack={() => setProductId("")} onClose={onClose} onCreated={onCreated} />;
  const failed = productId ? product.error ?? unitsError : null;
  return (
    <Modal open wide onClose={onClose} title="Create Pre-order" description="Let customers order a GreenFarm product before it arrives. Sellers open their own from their Products page.">
      {failed ? <ErrorState message={failed} onRetry={() => { product.reload(); if (unitsError) void reloadUnits(); }} />
        : productId ? <LoadingState label="Loading the product" /> : <ProductList onChoose={(chosen) => setProductId(chosen._id)} />}
    </Modal>
  );
}
