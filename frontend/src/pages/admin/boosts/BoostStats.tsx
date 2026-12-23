/**
 * BoostStats: the four figures at the top of the admin Boosts page: money from boosts, how many run now, payments not
 * finished and boosts that end soon. Module: pages/admin (Marketing). Parent: AdminBoosts.tsx.
 * Props: stats (lib/boostStats.ts). A long amount, like GH₵12,345.00, gets smaller letters (data-long). showRevenue: the Super
 * Admin only, as other staff see no totals of the shop's money here. No state, no requests.
 */
import type { ReactNode } from "react";
import { ClockIcon, CoinsIcon, CreditCardIcon, TrendingDownIcon, TrendingUpIcon, ZapIcon, type LucideIcon } from "lucide-react";
import { EXPIRING_DAYS, REVENUE_DAYS, type BoostStats as Stats } from "../lib/boostStats";
import { change, money, number, plural } from "../lib/format";
import styles from "./boosts.module.css";

function Stat({ title, icon: Icon, value, children }: { title: string; icon: LucideIcon; value: string; children: ReactNode }) {
  return (
    <article className={styles.stat}>
      <span className={styles.tile} aria-hidden="true"><Icon /></span>
      <div className={styles.statBody}>
        <h2>{title}</h2>
        <p className={styles.statValue} data-long={value.length > 10 || undefined}>{value}</p>
        <p className={styles.statNote}>{children}</p>
      </div>
    </article>
  );
}

/** The last 30 days beside the 30 before. Without anything before, a percentage would mean nothing, so it says so.
 * Also used by the Brand Advertising page (brands/BrandStats.tsx). */
export function RevenueNote({ revenue }: { revenue: { now: number; before: number } | null }) {
  if (!revenue) return <>See Revenue for the exact amount.</>;
  const percent = change(revenue.now, revenue.before);
  if (percent === null) return <>{revenue.now ? `Nothing in the ${REVENUE_DAYS} days before` : `Nothing in the ${REVENUE_DAYS} days before either`}</>;
  const Arrow = percent < 0 ? TrendingDownIcon : TrendingUpIcon;
  return <><span className={styles.change} data-down={percent < 0 || undefined}><Arrow aria-hidden="true" /> {percent > 0 && "+"}{percent}%</span> vs. the {REVENUE_DAYS} days before</>;
}

export default function BoostStats({ stats, showRevenue }: { stats: Stats; showRevenue: boolean }) {
  const { revenue, running, payments, expiring, onlyLatest } = stats;
  return (
    <section aria-label="Boost figures">
      <div className={styles.stats}>
        {showRevenue && <Stat title={`${REVENUE_DAYS}-day boost revenue`} icon={CoinsIcon} value={revenue ? money(revenue.now) : "–"}><RevenueNote revenue={revenue} /></Stat>}
        <Stat title="Running now" icon={ZapIcon} value={number(running.products + running.stores)}>{plural(running.products, "product")}, {plural(running.stores, "store")}</Stat>
        <Stat title="Pending payments" icon={CreditCardIcon} value={number(payments.waiting + payments.toCheck)}>{number(payments.waiting)} not paid yet, {number(payments.toCheck)} to check</Stat>
        <Stat title="Ending soon" icon={ClockIcon} value={number(expiring)}>In the next {EXPIRING_DAYS} days</Stat>
      </div>
      {onlyLatest && <p className={styles.statsHint}>Counted from the latest 100 adverts.</p>}
    </section>
  );
}
