/**
 * StockEditor: changes the stock of one option in place: minus, the number, plus, and buttons that add a delivery at
 * once ("+10"). Save appears once the number is different. Module: pages/admin/catalogue; used by the stock pages.
 * API: productsApi.update with expectedStock, the number that was on the screen. If an order took some meanwhile, the server
 * refuses instead of overwriting it, and onStale reads the list again.
 * Props: product, option, amounts (what the quick buttons add), onSaved(product), onStale.
 */
import { useState, type FormEvent } from "react";
import { CheckIcon, LoaderCircleIcon, MinusIcon, PlusIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import { ApiError } from "../../../frontApisRoute/client";
import { productsApi, type AdminProduct } from "../../../frontApisRoute/products";
import type { ProductVariant } from "../../../types";
import { number } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "./stock.module.css";

interface Props { product: AdminProduct; option: ProductVariant; amounts: number[]; onSaved: (product: AdminProduct) => void; onStale: () => void }

export default function StockEditor({ product, option, amounts, onSaved, onStale }: Props) {
  const [value, setValue] = useState(String(option.stock));
  const [saving, setSaving] = useState(false);
  const stock = Number(value), valid = value.trim() !== "" && Number.isInteger(stock) && stock >= 0, changed = value !== String(option.stock);
  const name = `${product.name}, ${option.label}`;
  const add = (amount: number) => setValue(String(Math.max(0, (valid ? stock : option.stock) + amount)));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || !changed || saving) return;
    setSaving(true);
    try {
      const result = await productsApi.update(product._id, { variants: [{ _id: option._id, stock, expectedStock: option.stock }] });
      toast.success(`${name}: ${number(stock)} in stock`);
      onSaved(result.product);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to update the stock"));
      if (error instanceof ApiError && error.currentStock !== undefined) onStale();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.editor} onSubmit={save} aria-label={`Stock of ${name}`}>
      <div className={styles.stepper}>
        <button type="button" onClick={() => add(-1)} disabled={saving || (valid && stock === 0)} aria-label={`One less of ${name}`}><MinusIcon aria-hidden="true" /></button>
        <input type="number" min={0} step={1} inputMode="numeric" value={value} onChange={(event) => setValue(event.target.value)} aria-label={`Stock for ${name}`} aria-invalid={!valid} />
        <button type="button" onClick={() => add(1)} disabled={saving} aria-label={`One more of ${name}`}><PlusIcon aria-hidden="true" /></button>
      </div>
      {changed ? (
        <>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!valid || saving}>{saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <CheckIcon aria-hidden="true" />} Save</button>
          <button type="button" className={styles.quick} onClick={() => setValue(String(option.stock))} disabled={saving}>Undo</button>
        </>
      ) : amounts.map((amount) => <button key={amount} type="button" className={styles.quick} onClick={() => add(amount)} aria-label={`Add ${amount} to ${name}`}>+{number(amount)}</button>)}
      {!valid && <small role="alert">Use a whole number, 0 or more.</small>}
    </form>
  );
}
