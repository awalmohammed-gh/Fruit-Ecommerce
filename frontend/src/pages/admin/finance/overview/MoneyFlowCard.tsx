/**
 * MoneyFlowCard: "How the money flows", from the customer, through GreenFarm, to the sellers, with this period's real
 * amounts at each step. Module: admin, finance. Props: data. No state, no requests.
 */
import { ArrowRightIcon, LeafIcon, RouteIcon, StoreIcon, UsersIcon, type LucideIcon } from "lucide-react";
import type { FinanceOverview } from "../../../../frontApisRoute/finance";
import { money, plural } from "../../lib/format";
import { keptFromOrders, sumMoney } from "../../lib/moneyOverview";
import styles from "./moneyOverview.module.css";

interface Step { who: string; does: string; amount: number; text: string; icon: LucideIcon }

export default function MoneyFlowCard({ data }: { data: FinanceOverview }) {
  const steps: Step[] = [
    { who: "Customers", does: "paid", amount: data.collected, text: "For products, delivery and tax.", icon: UsersIcon },
    { who: "GreenFarm", does: "keeps", amount: keptFromOrders(data), text: "Its own goods, delivery fees and percentage, after riders and refunds.", icon: LeafIcon },
    { who: "Sellers", does: "were sent", amount: data.paidToSellers.amount, text: `In ${plural(data.paidToSellers.count, "payment")} this period. ${money(data.now.sellers.total)} is still owed today.`, icon: StoreIcon },
  ];
  const paidDirectly = sumMoney(data.boosts.products.amount, data.boosts.stores.amount, data.brandAdverts.amount);
  return (
    <section className={`${styles.card} ${styles.flowCard}`}>
      <div className={styles.flowHead}>
        <span className={styles.tile} aria-hidden="true"><RouteIcon /></span>
        <div>
          <h2>How the money flows</h2>
          <p>From the customer to the seller, in this period.</p>
        </div>
      </div>
      <ol className={styles.flow}>
        {steps.map(({ who, does, amount, text, icon: Icon }, index) => (
          <li key={who}>
            {index > 0 && <ArrowRightIcon className={styles.flowArrow} aria-hidden="true" />}
            <div className={styles.flowStep}>
              <Icon className={styles.flowIcon} aria-hidden="true" />
              <h3>{who} <span>{does}</span></h3>
              <strong>{money(amount)}</strong>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className={styles.flowNote}>Sellers and brands also paid GreenFarm {money(paidDirectly)} directly for boosts and adverts. Tax is kept aside and is never GreenFarm's.</p>
    </section>
  );
}
