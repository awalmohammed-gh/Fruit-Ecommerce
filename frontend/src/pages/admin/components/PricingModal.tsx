/**
 * PricingModal: puts one selling option of a product on sale (or takes it off; a product with several asks which) by setting the original "was" price and the selling price;
 * the server works out the discount. Module: shared by the admin products and deals pages and the seller workspace
 * promotions (Phase 9). Props: product (with its options), optionId (the option to start on), onClose, onSaved, and
 * save (optional: the call that stores the prices; the admin catalogue update by default, the seller's own product
 * route in the seller workspace). State: option, price, original, saving, error. Validation: a price above zero, and the
 * original price not below the selling price (the server checks again). Permissions are enforced by the server.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import Thumb from "../../../components/admin/Thumb";
import Badge from "../../../components/admin/Badge";
import { Notice } from "../../../components/admin/States";
import { productsApi, type AdminProduct } from "../../../frontApisRoute/products";
import type { OptionInput } from "../../../utils/optionForm";
import { activeOptions, optionsOf, type Sold } from "../../../utils/sellingOptions";
import type { ProductVariant } from "../../../types";
import { discountPreview } from "../lib/useCategories";
import { money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

type PricedItem = Sold & Pick<AdminProduct, "name" | "image">;
interface PricingModalProps {
  product: PricedItem; optionId?: string; onClose: () => void; onSaved: (product: PricedItem) => void;
  save?: (variants: OptionInput[]) => Promise<{ product: PricedItem }>;
}
/** The "was" price to start from: the option's, when it is on sale, or its price. */
const wasPrice = (option: ProductVariant) => Math.max(option.originalPrice ?? 0, option.price);

// Sets a sale: the "was" price plus the new selling price. The server calculates the discount.
export default function PricingModal({ product, optionId, onClose, onSaved, save: store }: PricingModalProps) {
  const options = activeOptions(product);
  const [option, setOption] = useState<ProductVariant>(() => options.find((entry) => entry._id === optionId) ?? options.find((entry) => entry.price === product.price) ?? options[0]!);
  const onSale = wasPrice(option) > option.price;
  const [price, setPrice] = useState(String(option.price));
  const [original, setOriginal] = useState(String(wasPrice(option)));
  const choose = (next: ProductVariant) => { setOption(next); setPrice(String(next.price)); setOriginal(String(wasPrice(next))); setError(""); };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const priceValue = Number(price);
  const originalValue = Number(original);
  const valid = price.trim() !== "" && original.trim() !== "" && priceValue > 0 && originalValue >= 0;
  const tooLow = valid && originalValue < priceValue;
  const discount = valid ? discountPreview(priceValue, originalValue) : 0;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || tooLow || saving) return;
    setSaving(true);
    setError("");
    try {
      const variants = [{ _id: option._id, price: priceValue, originalPrice: originalValue }];
      const result = store ? await store(variants) : await productsApi.update(product._id, { variants });
      const saved = optionsOf(result.product).find((entry) => entry._id === option._id)?.discount ?? 0;
      const name = options.length > 1 ? `${result.product.name} (${option.label})` : result.product.name;
      toast.success(saved > 0 ? `${name} is now ${saved}% off` : `${name} price updated`);
      onSaved(result.product);
    } catch (error) {
      setError(errorMessage(error, "Unable to update pricing"));
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} busy={saving} title={onSale ? "Edit deal" : "Create deal"} description="Customers see the original price struck through next to the selling price."
      footer={
        <>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="pricing-form" className={`${ui.button} ${ui.primary}`} disabled={!valid || tooLow || saving}>
            {saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Save pricing
          </button>
        </>
      }>
      <form id="pricing-form" onSubmit={save} className={styles.stack16}>
        <div className={ui.productCell}>
          <Thumb src={product.image} size={48} />
          <div className={ui.cellStack}>
            <span className={ui.cellPrimary}>{product.name}</span>
            <span className={ui.cellSecondary}>{option.label} · now {money(option.price)}</span>
          </div>
        </div>
        {options.length > 1 && (
          <div className={ui.field}>
            <label className={ui.label} htmlFor="deal-option">Selling option</label>
            <select id="deal-option" className={ui.select} value={option._id} disabled={saving} onChange={(event) => choose(options.find((entry) => entry._id === event.target.value)!)}>
              {options.map((entry) => <option key={entry._id} value={entry._id}>{entry.label} · {money(entry.price)}{(entry.discount ?? 0) > 0 ? ` (${entry.discount}% off)` : ""}</option>)}
            </select>
          </div>
        )}
        <div className={ui.formGrid}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="deal-original">Original price</label>
            <div className={ui.affix}><span className={ui.affixText}>GHS</span><input id="deal-original" className={`${ui.input} ${ui.num}`} type="number" min={0} step="0.01" value={original} onChange={(event) => setOriginal(event.target.value)} /></div>
            <span className={ui.hint}>The price before the discount.</span>
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="deal-price">Selling price</label>
            <div className={ui.affix}><span className={ui.affixText}>GHS</span><input id="deal-price" className={`${ui.input} ${ui.num}`} type="number" min={0} step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} autoFocus /></div>
            <span className={ui.hint}>What customers pay.</span>
          </div>
        </div>
        <div className={styles.inlineStatus}>
          <span className={ui.hint}>Discount</span>
          {discount > 0 ? <Badge tone="deal">{discount}% off · saves {money(originalValue - priceValue)}</Badge> : <Badge tone="neutral">No discount</Badge>}
        </div>
        {tooLow && <Notice tone="error">The original price can't be lower than the selling price.</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
