/**
 * MoneyNowCard: "Money right now", today's money on its way, whatever period is chosen. Module: admin, finance.
 * Each row opens the page where that money is handled. Under them, what "Owed to sellers" is made of.
 * Props: now (the server's figures of today). No state, no requests.
 */
import { Link } from "react-router-dom";
import { BanknoteIcon, ChevronRightIcon, SmartphoneIcon, StoreIcon, TriangleAlertIcon, type LucideIcon } from "lucide-react";
import type { FinanceOverview } from "../../../../frontApisRoute/finance";
import { money, plural } from "../../lib/format";
import InfoHeading from "./InfoHeading";
import styles from "./moneyOverview.module.css";

interface Row { title: string; text: string; amount: number; to: string; icon: LucideIcon; tone: string }

export default function MoneyNowCard({ now }: { now: FinanceOverview["now"] }) {
  const { sellers, mobileMoneyToCheck } = now;
  const rows: Row[] = [
    { title: "Cash with riders", text: "Collected from customers, not handed in yet.", amount: now.cashWithRiders, to: "/admin/delivery/cash", icon: BanknoteIcon, tone: styles.toneGreen },
    { title: "Mobile money to check", text: `${plural(mobileMoneyToCheck.count, "payment")} waiting to be confirmed.`, amount: mobileMoneyToCheck.amount, to: "/admin/delivery/cash?tab=mobile-money", icon: SmartphoneIcon, tone: styles.toneBlue },
    { title: "Missing from riders", text: "Cash that was short when it was counted.", amount: now.shortages, to: "/admin/delivery/cash?tab=missing", icon: TriangleAlertIcon, tone: styles.toneRed },
    { title: "Owed to sellers", text: "For their sales. The parts are below.", amount: sellers.total, to: "/admin/finance/sellers", icon: StoreIcon, tone: styles.toneAmber },
  ];
  const owedParts: [label: string, amount: number][] = [
    ["Not with GreenFarm yet", sellers.waiting],
    ["In the waiting days", sellers.holding],
    ["Can be paid", sellers.ready],
    ["Being sent", sellers.sending],
  ];
  if (sellers.corrections !== 0) owedParts.push(["Refunds and corrections", sellers.corrections]);

  return (
    <section className={styles.card}>
      <InfoHeading title="Money right now" info="Money on its way today. These figures don't change with the period you choose at the top." />
      <p className={styles.cardText}>Today's money on its way, whatever the period.</p>
      <ul className={styles.nowRows}>
        {rows.map(({ title, text, amount, to, icon: Icon, tone }) => (
          <li key={title}>
            <Link to={to} className={`${styles.nowRow} ${tone}`}>
              <span className={styles.tile} aria-hidden="true"><Icon /></span>
              <span className={styles.nowText}><b>{title}</b><span>{text}</span></span>
              <strong>{money(amount)}</strong>
              <ChevronRightIcon className={styles.chevron} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <dl className={styles.owedParts} aria-label="What is owed to sellers">
        {owedParts.map(([label, amount]) => <div key={label}><dt>{label}</dt><dd>{money(amount)}</dd></div>)}
      </dl>
    </section>
  );
}
