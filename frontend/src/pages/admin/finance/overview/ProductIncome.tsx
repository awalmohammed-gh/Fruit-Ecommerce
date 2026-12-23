/**
 * ProductIncome: the two ways GreenFarm earns from products, side by side, so they are never mixed up:
 * what it sells itself (all of it is GreenFarm's) and its percentage of what sellers sell (the rest is the seller's).
 * Module: admin, finance. Parent: FinanceOverview.tsx. Props: data. No state, no requests.
 */
import { Link } from "react-router-dom";
import { ArrowRightIcon, LeafIcon, PercentIcon } from "lucide-react";
import type { FinanceOverview } from "../../../../frontApisRoute/finance";
import { money } from "../../lib/format";
import { sumMoney } from "../../lib/moneyOverview";
import styles from "./moneyOverview.module.css";

export default function ProductIncome({ data }: { data: FinanceOverview }) {
  const { ownGoods, commission, sellerGoods, commissionOn } = data;
  const ownProducts = sumMoney(ownGoods.sold, -ownGoods.refunded);
  const percentage = sumMoney(commission.taken, -commission.returned);
  const noPercentageYet = !commissionOn && percentage === 0;
  return (
    <section className={styles.productIncome} aria-label="Income from products">
      <div className={styles.toneGreen}>
        <span className={styles.tile} aria-hidden="true"><LeafIcon /></span>
        <h2>GreenFarm's own products</h2>
        <strong>{money(ownProducts)}</strong>
        <p>Products GreenFarm sells itself, after refunds. All of it is GreenFarm's.</p>
      </div>
      <div className={styles.toneBlue}>
        <span className={styles.tile} aria-hidden="true"><PercentIcon /></span>
        <h2>Percentage from sellers' products</h2>
        <strong>{money(percentage)}</strong>
        <p>
          {noPercentageYet
            ? `Sellers sold ${money(sellerGoods)}. GreenFarm keeps no percentage of it yet.`
            : `GreenFarm's part of the ${money(sellerGoods)} sellers sold, after refunds. The rest is the sellers'.`}
        </p>
        <Link to="/admin/finance/percentages" className={styles.cardLink}>Percentages <ArrowRightIcon aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
