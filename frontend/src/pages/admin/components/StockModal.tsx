/**
 * StockModal: sets the stock of one selling option of a product (a product with several asks which one), with +/- and quick-add buttons and a preview of the stock
 * badge. Module: shared by the admin products, inventory and dashboard pages and the seller workspace (Phase 9).
 * Props: product (with its options), optionId (the option to start on), threshold (low-stock limit), onClose, onSaved,
 * and save (optional: the call that stores the change; the admin catalogue update by default, the seller's own product route in the
 * seller workspace). State: option, value, saving, error. The figure seen is sent along (expectedStock), so an order
 * that came in meanwhile is never overwritten: the server refuses, and the dialog shows the new figure. Shows saving, validation and server errors inline.
 * Only options sold from stock can be chosen. One on pre-order gets its goods on the Pre-orders page, where customers who
 * are waiting are supplied first; when a product has nothing else, the dialog says so.
 * The server checks the permission and the owner of the product; this dialog only collects the number.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon, MinusIcon, PlusIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import Thumb from "../../../components/admin/Thumb";
import { StockBadge } from "../../../components/admin/Badge";
import { Notice } from "../../../components/admin/States";
import { ApiError } from "../../../frontApisRoute/client";
import { productsApi, type AdminProduct } from "../../../frontApisRoute/products";
import type { OptionInput } from "../../../utils/optionForm";
import { activeOptions, soldFromStock, type Sold } from "../../../utils/sellingOptions";
import type { ProductVariant } from "../../../types";
import { number } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

type StockItem = Sold & Pick<AdminProduct, "name" | "image">;
interface StockModalProps {
  product: StockItem; optionId?: string; threshold: number; onClose: () => void; onSaved: (product: StockItem) => void;
  save?: (variants: OptionInput[]) => Promise<{ product: StockItem }>;
}

// Quick stock update used by the products, inventory and dashboard screens.
export default function StockModal(props: StockModalProps) {
  const options = activeOptions(props.product).filter(soldFromStock);
  if (options.length) return <StockForm {...props} options={options} />;
  return (
    <Modal open onClose={props.onClose} title="Update stock" description={props.product.name}
      footer={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={props.onClose}>Close</button>}>
      <Notice tone="info">This isn't sold from stock now. For a product on pre-order, record the goods on the Pre-orders page when they arrive. To sell it from stock, edit the product and change its availability.</Notice>
    </Modal>
  );
}

function StockForm({ product, options, optionId, threshold, onClose, onSaved, save: store }: StockModalProps & { options: ProductVariant[] }) {
  // Starts on the option asked for, or the one that needs restocking most. Its stock is the figure the edit is based on.
  const [option, setOption] = useState<ProductVariant>(() => options.find((entry) => entry._id === optionId) ?? options.reduce((low, entry) => (entry.stock < low.stock ? entry : low)));
  const [value, setValue] = useState(String(option.stock));
  const choose = (next: ProductVariant) => { setOption(next); setValue(String(next.stock)); setError(""); };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const stock = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(stock) && stock >= 0;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError("");
    try {
      const variants = [{ _id: option._id, stock, expectedStock: option.stock }];
      const result = store ? await store(variants) : await productsApi.update(product._id, { variants });
      toast.success(`Stock for ${result.product.name}${options.length > 1 ? ` (${option.label})` : ""} set to ${number(stock)}`);
      onSaved(result.product);
    } catch (error) {
      if (error instanceof ApiError && error.currentStock !== undefined) setOption({ ...option, stock: error.currentStock });
      setError(errorMessage(error, "Unable to update stock"));
      setSaving(false);
    }
  };

  const adjust = (amount: number) => setValue(String(Math.max(0, (Number.isInteger(stock) ? stock : 0) + amount)));

  return (
    <Modal open onClose={onClose} busy={saving} title="Update stock" description="Set the number of units available to sell. Products at 0 stay listed as out of stock."
      footer={
        <>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="stock-form" className={`${ui.button} ${ui.primary}`} disabled={!valid || saving || stock === option.stock}>
            {saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Save stock
          </button>
        </>
      }>
      <form id="stock-form" onSubmit={save} className={styles.stack16}>
        <div className={ui.productCell}>
          <Thumb src={product.image} size={48} />
          <div className={ui.cellStack}>
            <span className={ui.cellPrimary}>{product.name}</span>
            <span className={ui.cellSecondary}>{option.label} · currently {number(option.stock)} in stock</span>
          </div>
        </div>
        {options.length > 1 && (
          <div className={ui.field}>
            <label className={ui.label} htmlFor="stock-option">Selling option</label>
            <select id="stock-option" className={ui.select} value={option._id} disabled={saving} onChange={(event) => choose(options.find((entry) => entry._id === event.target.value)!)}>
              {options.map((entry) => <option key={entry._id} value={entry._id}>{entry.label} · {number(entry.stock)} in stock</option>)}
            </select>
          </div>
        )}
        <div className={ui.field}>
          <label className={ui.label} htmlFor="stock-value">Units in stock</label>
          <div className={styles.stepper}>
            <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => adjust(-1)} aria-label="Remove one unit"><MinusIcon aria-hidden="true" /></button>
            <input id="stock-value" className={`${ui.input} ${ui.num}`} type="number" min={0} step={1} inputMode="numeric" value={value} onChange={(event) => setValue(event.target.value)} autoFocus />
            <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => adjust(1)} aria-label="Add one unit"><PlusIcon aria-hidden="true" /></button>
          </div>
          <div className={styles.quickRow}>
            {[10, 25, 50].map((amount) => <button key={amount} type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => adjust(amount)}>+{amount}</button>)}
            <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setValue("0")}>Mark out of stock</button>
          </div>
          {!valid && <span className={ui.hint} role="alert">Stock must be a whole number of zero or more.</span>}
        </div>
        {valid && <div className={styles.inlineStatus}><span className={ui.hint}>After saving</span><StockBadge stock={stock} threshold={threshold} /></div>}
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
