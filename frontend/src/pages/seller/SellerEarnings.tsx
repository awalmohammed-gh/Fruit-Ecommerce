/**
 * Seller earnings (/seller/:slug/earnings). Module: pages/seller. Parent: SellerLayout (SellerGate: earnings:read; also
 * open while suspended, because the money is still the seller's).
 * What the business sold, GreenFarm's part and what is left, over time and order by order, and withdrawing what is
 * ready. Nothing here sends money: GreenFarm's staff do. Its parts are in pages/seller/earnings/.
 *
 * State: which dialog is open. Hooks: useSellerWorkspace, useResource (scoped to the business).
 * API: GET /api/vendors/:slug/earnings; the chart and the orders load by themselves (EarningsOverTime, OrderEarnings).
 * The server scopes everything to this business and masks the account number.
 */
import { useState } from "react";
import { WalletIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { earningsApi } from "../../frontApisRoute/earnings";
import { useResource } from "../../hooks/useResource";
import { date, plural } from "../admin/lib/format";
import PayoutDetailsDialog from "./PayoutDetailsDialog";
import CommissionDialog from "./earnings/CommissionDialog";
import EarningsOverTime from "./earnings/EarningsOverTime";
import Figures from "./earnings/Figures";
import OrderEarnings from "./earnings/OrderEarnings";
import Payments from "./earnings/Payments";
import { AccountCard, SummaryCard } from "./earnings/PayoutCards";
import SalesShare from "./earnings/SalesShare";
import WithdrawCard from "./earnings/WithdrawCard";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./earnings/earnings.module.css";

export default function SellerEarnings() {
  const { seller, path } = useSellerWorkspace();
  const { data, error, reload } = useResource(`seller-earnings:${seller.slug}`, () => earningsApi.earnings(seller.slug), seller.slug);
  const [dialog, setDialog] = useState<"account" | "commission" | null>(null);
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading your earnings" />;
  const { balance, details, percentage } = data;
  const orderPath = seller.permissions.includes("orders:read") ? (id: string) => path(`orders/${id}`) : null;
  const openCommission = percentage.startsAt && seller.permissions.includes("catalog:read") ? () => setDialog("commission") : undefined;
  const close = () => setDialog(null);

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <span className={styles.headIcon} aria-hidden="true"><WalletIcon /></span>
        <PageHeader title="Earnings & withdrawals" description="Your sales, GreenFarm's commission, and the money you can withdraw." />
      </div>
      {percentage.startsAt && !percentage.on && <div className={styles.update}>
        <p><strong>Commission update:</strong> from {date(percentage.startsAt)}, GreenFarm keeps a percentage of your prices on new orders.</p>
        {openCommission && <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={openCommission}>View commission</button>}
      </div>}
      {balance?.late && details && <Notice>GreenFarm should have sent your money by {date(balance.payBy!)}, {plural(data.paymentDays, "day")} after it was ready. Contact GreenFarm and ask about it.</Notice>}

      {/* On a phone these come in this order; on a wide screen the withdrawal cards stand beside the rest. */}
      <div className={styles.columns}>
        <Figures data={data} />
        <div className={styles.side}>
          <WithdrawCard slug={seller.slug} data={data} onChanged={reload} />
          {(data.open || details) && <AccountCard details={details} isOwner={data.canChangeDetails} onEdit={() => setDialog("account")} />}
          <SummaryCard data={data} />
        </div>
        <div className={styles.main}>
          <EarningsOverTime slug={seller.slug} />
          <SalesShare totals={data.totals} about={percentage.on ? "GreenFarm keeps its percentage of your prices." : "GreenFarm keeps no percentage of new orders now."} onCommission={openCommission} />
        </div>
      </div>
      <OrderEarnings slug={seller.slug} open={data.open} orderPath={orderPath} corrections={data.corrections} />
      {data.open && <Payments payouts={data.payouts} orderPath={orderPath} />}

      {dialog === "account" && <PayoutDetailsDialog slug={seller.slug} networks={data.networks} details={details} onClose={close} onSaved={() => { close(); reload(); }} />}
      {dialog === "commission" && <CommissionDialog slug={seller.slug} onClose={close} />}
    </div>
  );
}
