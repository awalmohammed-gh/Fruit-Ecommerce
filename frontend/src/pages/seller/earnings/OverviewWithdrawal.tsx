/**
 * "Withdraw cash" on the seller's Home page, so the owner can ask for their money without opening Earnings.
 * Module: pages/seller/earnings. Parent: SellerOverview, for members who may see earnings (earnings:read).
 * It is the same card as on the Earnings page (WithdrawCard), with the same server rules and password.
 * Props: slug, round (changes when an order changed, so the amount stays right), earningsPath.
 * API: GET /api/vendors/:slug/earnings.
 */
import { ErrorState } from "../../../components/admin/States";
import { earningsApi } from "../../../frontApisRoute/earnings";
import { useResource } from "../../../hooks/useResource";
import WithdrawCard from "./WithdrawCard";
import styles from "./earnings.module.css";

export default function OverviewWithdrawal({ slug, round, earningsPath }: { slug: string; round: number; earningsPath: string }) {
  const { data, error, reload } = useResource(`seller-earnings:${slug}:${round}`, () => earningsApi.earnings(slug), slug);
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <div className={styles.withdrawLoading} role="status" aria-label="Loading your balance" />;
  return <WithdrawCard slug={slug} data={data} onChanged={reload} earningsPath={earningsPath} />;
}
