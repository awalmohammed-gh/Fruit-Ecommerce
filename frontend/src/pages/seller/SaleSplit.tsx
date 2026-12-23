/**
 * SaleSplit: how the money of a seller's sale is shared: the total, GreenFarm's cut and the seller's cut, as a bar and
 * in words. Module: pages/seller. Used by SellerOrderDetail (one order) and SellerEarnings (every paid order).
 *
 * Props: total (what the goods sold for), greenfarm (its percentage, in money), seller (what is left for the seller),
 * rate (" (10%)" when one percentage applies to everything), refunded (what a refund costs the seller, after GreenFarm
 * gives up its percentage on it).
 * Display only: every amount was worked out by the server when the order was placed (backend/services/commission.ts).
 */
import { money } from "../admin/lib/format";
import styles from "./SaleSplit.module.css";

interface SaleSplitProps { total: number; greenfarm: number; seller: number; rate?: string; refunded?: number }

export default function SaleSplit({ total, greenfarm, seller, rate = "", refunded = 0 }: SaleSplitProps) {
  return (
    <div className={styles.split}>
      <div className={styles.bar} aria-hidden="true">
        {seller > 0 && <span className={styles.seller} style={{ flexGrow: seller }} />}
        {greenfarm > 0 && <span className={styles.greenfarm} style={{ flexGrow: greenfarm }} />}
        {refunded > 0 && <span className={styles.refunded} style={{ flexGrow: refunded }} />}
      </div>
      <dl>
        <div><dt>Total sold</dt><dd>{money(total)}</dd></div>
        <div><dt><i className={styles.greenfarm} aria-hidden="true" />GreenFarm's cut{rate}</dt><dd>{greenfarm > 0 ? `−${money(greenfarm)}` : money(0)}</dd></div>
        {refunded > 0 && <div><dt><i className={styles.refunded} aria-hidden="true" />Refund, taken from your cut</dt><dd>−{money(refunded)}</dd></div>}
        <div className={styles.yours}><dt><i className={styles.seller} aria-hidden="true" />Your cut</dt><dd>{money(seller)}</dd></div>
      </dl>
    </div>
  );
}
