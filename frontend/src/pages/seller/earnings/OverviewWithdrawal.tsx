/**
 * The money on the seller's Home page: "Withdraw cash", so the owner can ask for it without opening Earnings, and the
 * payout card beside it (under it when there is no room). Module: pages/seller/earnings. Parent: SellerOverview, for
 * members who may see earnings (earnings:read).
 * "Withdraw cash" is the same card as on the Earnings page, with the same server rules and password.
 * Props: slug, round (changes when an order changed, so the amounts stay right), earningsPath.
 * API: GET /api/vendors/:slug/earnings, once for both cards.
 */
import { ErrorState } from "../../../components/admin/States";
import { earningsApi } from "../../../frontApisRoute/earnings";
import { useResource } from "../../../hooks/useResource";
import PayoutStatusCard from "./PayoutStatusCard";
import WithdrawCard from "./WithdrawCard";
import styles from "./earnings.module.css";

export default function OverviewWithdrawal({ slug, round, earningsPath }: { slug: string; round: number; earningsPath: string }) {
  const { data, error, reload } = useResource(`seller-earnings:${slug}:${round}`, () => earningsApi.earnings(slug), slug);
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <div className={styles.withdrawLoading} role="status" aria-label="Loading your balance" />;
  return (
    <div className={styles.money}>
      <div className={styles.moneyCards}>
        <WithdrawCard slug={slug} data={data} onChanged={reload} earningsPath={earningsPath} />
        <PayoutStatusCard data={data} earningsPath={earningsPath} />
      </div>
    </div>
  );
}
