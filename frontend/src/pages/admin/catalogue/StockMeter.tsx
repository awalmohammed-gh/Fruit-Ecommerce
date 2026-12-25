/**
 * StockMeter: how much of one option is left, as a number, a word and a bar with a mark at the low-stock limit.
 * Module: pages/admin/catalogue; used by the stock pages. The bar is decoration: the number and word say it all.
 */
import type { ProductVariant } from "../../../types";
import { soldFromStock } from "../../../utils/sellingOptions";
import { meterOf } from "../lib/catalogue";
import { number } from "../lib/format";
import { stockState } from "../lib/stock";
import styles from "./stock.module.css";

export default function StockMeter({ option, limit }: { option: ProductVariant; limit: number }) {
  if (!soldFromStock(option)) return <div className={styles.meter} data-state="other"><span>{option.availability === "pre-order" ? "On pre-order" : "Not for sale now"}</span></div>;
  const state = stockState(option.stock, limit);
  return (
    <div className={styles.meter} data-state={state}>
      <span>{state === "out" ? <strong>Sold out</strong> : <><strong>{number(option.stock)}</strong> left{state === "low" && ", running low"}</>}</span>
      <i aria-hidden="true"><b style={{ width: `${meterOf(option.stock, limit)}%` }} /></i>
    </div>
  );
}
