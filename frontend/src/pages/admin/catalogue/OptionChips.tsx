/**
 * OptionChips: a product's selling options side by side, each with its price and what is left, so nobody has to open the
 * product to see which size ran out. Module: pages/admin/catalogue; used by Products and the Vendors Products review.
 * Props: product, threshold (the low-stock limit), and max (how many to show before "+2 more"; all by default).
 */
import { activeOptions, soldFromStock, type Sold } from "../../../utils/sellingOptions";
import { money, number } from "../lib/format";
import { stockState } from "../lib/stock";
import ui from "../../../components/admin/ui.module.css";
import styles from "./catalogue.module.css";

export default function OptionChips({ product, threshold, max = Infinity }: { product: Sold; threshold: number; max?: number }) {
  const options = activeOptions(product);
  return (
    <ul className={styles.options} aria-label="Selling options">
      {options.slice(0, max).map((option) => {
        const state = soldFromStock(option) ? stockState(option.stock, threshold) : "other";
        const left = state === "other" ? (option.availability === "pre-order" ? "On pre-order" : "Not for sale") : state === "out" ? "Sold out" : `${number(option.stock)} left`;
        return (
          <li key={option._id} data-state={state}>
            <span>{option.label}</span>
            <strong>{money(option.price)}{(option.discount ?? 0) > 0 && <s className={ui.strike}>{money(option.originalPrice!)}</s>}</strong>
            <small>{left}{(option.discount ?? 0) > 0 && <em>{option.discount}% off</em>}</small>
          </li>
        );
      })}
      {options.length > max && <li data-state="more"><span>+{options.length - max} more</span></li>}
    </ul>
  );
}
