/**
 * The four figures at the top of the seller's Earnings page. Module: pages/seller/earnings. Parent: SellerEarnings.
 * Total sales (with the last 30 days as a line), what GreenFarm kept, what is left, and what can be withdrawn now.
 * Props: data (GET /earnings). Display only.
 */
import type { ReactNode } from "react";
import { BanknoteIcon, PercentIcon, ShoppingBagIcon, WalletIcon, type LucideIcon } from "lucide-react";
import type { SellerEarnings } from "../../../frontApisRoute/earnings";
import { percentText } from "../../../utils/commission";
import { trendPaths } from "../../admin/lib/dashboard";
import { change, date, money } from "../../admin/lib/format";
import { sharesOf } from "../lib/earnings";
import styles from "./earnings.module.css";

interface FigureProps { label: string; value: number; icon: LucideIcon; note: ReactNode; kind?: "fee" | "ready"; children?: ReactNode }

function Figure({ label, value, icon: Icon, note, kind, children }: FigureProps) {
  return (
    <div className={styles.figure} data-kind={kind}>
      <span className={styles.figureIcon} aria-hidden="true"><Icon /></span>
      <h2>{label}</h2>
      <p className={styles.figureValue}>{money(value)}</p>
      <p className={styles.figureNote}>{note}</p>
      {children}
    </div>
  );
}

export default function Figures({ data: { totals, recent, balance, open, details } }: { data: SellerEarnings }) {
  const share = sharesOf(totals.sales, totals.commission), growth = change(recent.sales, recent.before);
  const line = recent.sales > 0 && trendPaths(recent.daily);
  const ready = !open ? "Not open yet" : !balance || balance.available <= 0 ? "Nothing ready yet" : !details ? "Add where to send it" : balance.late ? "Ready now" : balance.payBy ? `Sent by ${date(balance.payBy)} at the latest` : "GreenFarm sends this next";
  return (
    <section className={styles.figures} aria-label="Your earnings since the beginning">
      <Figure label="Total sales" icon={ShoppingBagIcon} value={totals.sales}
        note={growth === null ? `${money(recent.sales)} in the last 30 days` : <><b data-way={growth < 0 ? "down" : "up"}>{growth > 0 && "+"}{growth}%</b> on the 30 days before</>}>
        {line && <svg className={styles.trend} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d={line.area} /><path d={line.line} /></svg>}
      </Figure>
      <Figure label="GreenFarm fees" icon={PercentIcon} kind="fee" value={totals.commission} note={`${percentText(share.greenfarm)} of total sales`} />
      <Figure label="Net earnings" icon={WalletIcon} value={totals.earned} note="Your share, before refunds" />
      <Figure label="Available" icon={BanknoteIcon} kind="ready" value={Math.max(0, balance?.available ?? 0)} note={ready} />
    </section>
  );
}
