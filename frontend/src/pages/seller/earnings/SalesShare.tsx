/**
 * "How your sales are shared": a ring and a list with the seller's and GreenFarm's part of every paid sale.
 * Module: pages/seller/earnings. Parent: SellerEarnings.
 * Props: totals (GET /earnings), about (one sentence on what GreenFarm keeps now), onCommission (opens the percentages;
 * left out when the member may not see them). Display only: the server worked every amount out when the order was placed.
 */
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import type { SellerEarnings } from "../../../frontApisRoute/earnings";
import { percentText } from "../../../utils/commission";
import { money, plural } from "../../admin/lib/format";
import { sharesOf } from "../lib/earnings";
import styles from "./earnings.module.css";

interface SalesShareProps { totals: SellerEarnings["totals"]; about: string; onCommission?: () => void }

export default function SalesShare({ totals, about, onCommission }: SalesShareProps) {
  const share = sharesOf(totals.sales, totals.commission);
  return (
    <Panel className={styles.roomyHead} title="How your sales are shared" description={`${plural(totals.orders, "paid order")} since the beginning, before refunds. ${about}`}
      actions={onCommission && <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onCommission}>View commission</button>}>
      <div className={styles.share}>
        <div className={styles.ring}>
          {/* pathLength 100 makes one percent of the sales one unit of the circle. */}
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="43" />
            {totals.sales > 0 && <circle className={styles.ringYours} cx="50" cy="50" r="43" pathLength={100} strokeDasharray={`${share.seller} 100`} />}
            {share.greenfarm > 0 && <circle className={styles.ringFee} cx="50" cy="50" r="43" pathLength={100} strokeDasharray={`${share.greenfarm} 100`} strokeDashoffset={-share.seller} />}
          </svg>
          <p>{totals.sales > 0 ? <><strong>{percentText(share.seller)}</strong> your share</> : "No sales yet"}</p>
        </div>
        <dl className={styles.shareList}>
          <div><dt><i className={styles.dotYours} aria-hidden="true" />Your earnings{totals.sales > 0 && ` (${percentText(share.seller)})`}</dt><dd>{money(totals.earned)}</dd></div>
          <div><dt><i className={styles.dotFee} aria-hidden="true" />GreenFarm commission{totals.sales > 0 && ` (${percentText(share.greenfarm)})`}</dt><dd>{money(totals.commission)}</dd></div>
          <div className={styles.shareTotal}><dt>Total sales</dt><dd>{money(totals.sales)}</dd></div>
        </dl>
      </div>
    </Panel>
  );
}
