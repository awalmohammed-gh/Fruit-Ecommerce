/**
 * MoneyGoes: who the money received belongs to, as a ring with its list, and three figures beside it: what is in
 * GreenFarm's hands, what sellers are still owed, and what went back to customers. Module: admin, revenue. Props: data.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CircleCheckIcon, ClockIcon, NetworkIcon, RefreshCwIcon, type LucideIcon } from "lucide-react";
import type { Income } from "../../../frontApisRoute/finance";
import { money, plural } from "../lib/format";
import { isLongAmount, shareText } from "../lib/moneyOverview";
import { moneyShares } from "../lib/revenuePage";
import CardHead from "./CardHead";
import styles from "./revenue.module.css";

function Side({ icon: Icon, tone, title, amount, to, children }: { icon: LucideIcon; tone: "green" | "amber" | "red"; title: string; amount: number; to?: string; children: ReactNode }) {
  const inside = <><span className={styles.sideIcon} aria-hidden="true"><Icon /></span><h3>{title}</h3><strong>{money(amount)}</strong><p>{children}</p></>;
  return to ? <Link to={to} className={styles.side} data-tone={tone}>{inside}</Link> : <div className={styles.side} data-tone={tone}>{inside}</div>;
}

export default function MoneyGoes({ data }: { data: Income }) {
  const { received, refunds, owedToSellers } = data;
  const parts = moneyShares(data), pieces = parts.filter((part) => part.share > 0), total = money(received.total);
  // Two units of the ring's 100 between pieces; one piece alone closes the ring.
  const gap = pieces.length > 1 ? 1 : 0;
  return (
    <section className={`${styles.card} ${styles.goes}`} aria-labelledby="money-goes">
      <div className={styles.goesMain}>
        <CardHead icon={NetworkIcon} id="money-goes" title="Where the Money Goes" text={`Allocation of the total funds collected (${total}).`} />
        <div className={styles.goesBody}>
          <div className={styles.ring}>
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="43" />
              {pieces.map(({ owner, share, start }) => <circle key={owner} data-owner={owner} cx="50" cy="50" r="43" pathLength={100} strokeDasharray={`${Math.max(share - gap, .5)} 100`} strokeDashoffset={-start} />)}
            </svg>
            <p><strong data-long={isLongAmount(total) || undefined}>{total}</strong><span>Total Collected</span></p>
          </div>
          <dl className={styles.shares}>
            {parts.map(({ owner, name, amount, share }) => <div key={owner}><dt><i data-owner={owner} aria-hidden="true" />{name} <span>({shareText(share)}){owner === "greenfarm" && data.income.refunds > 0 && ", before refunds"}</span></dt><dd>{money(amount)}</dd></div>)}
          </dl>
        </div>
      </div>
      <div className={styles.sides}>
        <Side icon={CircleCheckIcon} tone="green" title="Settled Payments" amount={received.settled}>
          {received.total > 0 ? `${shareText((received.settled / received.total) * 100)} of collected funds` : "Nothing collected yet"}
        </Side>
        <Side icon={ClockIcon} tone="amber" title="Pending Payouts" amount={owedToSellers} to="/admin/finance/sellers">To be paid to sellers now</Side>
        <Side icon={RefreshCwIcon} tone="red" title="Refunds" amount={refunds.total} to="/admin/finance/refunds">{plural(refunds.count, "refund")} to customers</Side>
      </div>
    </section>
  );
}
