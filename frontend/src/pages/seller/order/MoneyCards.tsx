/**
 * The two money cards of the order page: "Order earnings", how the sale is shared between the seller and GreenFarm, and
 * "Payout status", where the seller's part is now. Module: pages/seller/order. Parent: SellerOrderDetail.
 * Props: order (with earnings, which the server sends only to members who may see them), earningsPath.
 * Display only: every amount was worked out by the server when the order was placed (backend/services/commission.ts), and
 * the payout state follows the rules GreenFarm pays by (backend/services/sellerOrder.ts payoutOf).
 */
import { Link } from "react-router-dom";
import { CoinsIcon, InfoIcon, WalletIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import Panel from "../../../components/admin/Panel";
import type { SellerOrderDetail } from "../../../frontApisRoute/vendors";
import { percentText } from "../../../utils/commission";
import { date, money } from "../../admin/lib/format";
import pages from "../../admin/pages.module.css";
import { payoutWords, sameRate } from "../lib/orderPage";
import styles from "./order.module.css";

interface MoneyCardsProps { order: SellerOrderDetail; earningsPath: string }

export function EarningsCard({ order }: Pick<MoneyCardsProps, "order">) {
  const { commission, refunds, receive } = order.earnings!, rate = sameRate(order.items);
  return (
    <Panel icon={WalletIcon} className={styles.card} title="Order earnings" description="How this sale is shared between you and GreenFarm.">
      <dl className={styles.money}>
        <div><dt>Product sales</dt><dd>{money(order.subtotal)}</dd></div>
        <div><dt>GreenFarm commission{rate !== null && ` (${percentText(rate)})`}</dt><dd>{commission > 0 ? `− ${money(commission)}` : money(0)}</dd></div>
        {refunds !== 0 && <div><dt>{refunds < 0 ? "Refund to the customer" : "Correction"}</dt><dd>{refunds < 0 ? `− ${money(-refunds)}` : `+ ${money(refunds)}`}</dd></div>}
      </dl>
      <dl className={styles.total}><div><dt>Net seller earnings</dt><dd>{money(receive)}</dd></div></dl>
      <p className={styles.info}><InfoIcon aria-hidden="true" /><span><strong>{order.isPaid ? "Payment is confirmed" : "Not paid for yet"}</strong>
        {order.isPaid ? "The customer has paid for this order. Delivery and tax are not part of your earnings." : "The customer pays when the order arrives. Delivery and tax are not part of your earnings."}</span></p>
    </Panel>
  );
}

export function PayoutCard({ order, earningsPath }: MoneyCardsProps) {
  const words = payoutWords(order, (at) => date(at, true));
  return (
    <Panel icon={CoinsIcon} className={styles.card} title="Payout status" actions={<Badge tone={words.tone} dot={false}>{words.badge}</Badge>}>
      <p className={styles.payout} data-tone={words.tone}>{words.text}{words.strong && <strong> {words.strong}</strong>}</p>
      <Link to={earningsPath} className={`${pages.textLink} ${styles.cardLink}`}>See all your earnings</Link>
    </Panel>
  );
}
