/**
 * MoneyCards: the four main figures at the top of the Money overview. Module: admin, finance.
 * Props: data (the server's figures). No state, no requests.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, CoinsIcon, LandmarkIcon, StoreIcon, WalletIcon, type LucideIcon } from "lucide-react";
import type { FinanceOverview } from "../../../../frontApisRoute/finance";
import { money, plural } from "../../lib/format";
import { isLongAmount, sumMoney } from "../../lib/moneyOverview";
import InfoHeading from "./InfoHeading";
import styles from "./moneyOverview.module.css";

interface MoneyCardProps { title: string; info: string; icon: LucideIcon; tone: string; amount: number; children: ReactNode }

function MoneyCard({ title, info, icon: Icon, tone, amount, children }: MoneyCardProps) {
  const text = money(amount);
  return (
    <article className={`${styles.moneyCard} ${tone}`}>
      <span className={styles.tile} aria-hidden="true"><Icon /></span>
      <div className={styles.moneyCardTop}>
        <InfoHeading level={3} title={title} info={info} />
        <p className={`${styles.amount} ${isLongAmount(text) ? styles.amountLong : ""}`}>{text}</p>
      </div>
      <div className={styles.moneyCardText}>{children}</div>
    </article>
  );
}

function CardLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className={styles.cardLink}>{children} <ArrowRightIcon aria-hidden="true" /></Link>;
}

export default function MoneyCards({ data }: { data: FinanceOverview }) {
  const { sellers } = data.now;
  return (
    <section className={styles.moneyCards} aria-label="Money figures">
      <MoneyCard title="GreenFarm's income" icon={CoinsIcon} tone={styles.toneGreen} amount={data.income}
        info="GreenFarm's own product sales, its percentage from sellers, delivery fees, boosts and brand adverts, after the riders' part and refunds.">
        <p>Yours to keep, before your own costs.</p>
      </MoneyCard>
      <MoneyCard title="Customers paid" icon={WalletIcon} tone={styles.toneAmber} amount={data.collected}
        info="Everything customers paid for delivered orders: products, delivery and tax. Part of it belongs to sellers, so it is not all income.">
        <p>For {plural(data.orders, "delivered order")}, with delivery and tax.</p>
      </MoneyCard>
      <MoneyCard title="Owed to sellers now" icon={StoreIcon} tone={styles.toneBlue} amount={sellers.total}
        info="What GreenFarm must still pay sellers for their sales. This is today's amount, whatever period you choose.">
        <p>{money(sellers.ready)} can be paid.</p>
        <CardLink to="/admin/finance/sellers">Pay sellers</CardLink>
      </MoneyCard>
      <MoneyCard title="Tax collected" icon={LandmarkIcon} tone={styles.tonePurple} amount={sumMoney(data.tax.collected, -data.tax.refunded)}
        info="Tax customers paid with their orders, less tax given back in refunds. It must be paid on, so it is never counted as income.">
        <p>{data.tax.on ? "Keep this aside, it isn't income." : "Tax is switched off for new orders."}</p>
        <CardLink to="/admin/finance/settings">Tax settings</CardLink>
      </MoneyCard>
    </section>
  );
}
