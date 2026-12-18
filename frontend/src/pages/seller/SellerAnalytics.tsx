/**
 * Seller sales and analytics page (Phase 9), at /seller/:slug/analytics: order totals for this business.
 *
 * Module: pages/seller. Parent: SellerLayout, behind SellerGate (analytics:read).
 * Hooks: useSellerWorkspace, useResource. API: GET /api/vendors/:slug/analytics.
 * States: loading, error with retry. Amounts are product sales recorded on orders, not settled earnings or payouts.
 *
 * Security: display only; the server computes the totals from this business's orders alone.
 */
import PageHeader from "../../components/admin/PageHeader";
import { useResource } from "../../hooks/useResource";
import { sellerApi } from "../../frontApisRoute/vendors";
import { money } from "../admin/lib/format";
import { sellerCard } from "./SellerForms";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

export default function SellerAnalytics() {
  const { seller } = useSellerWorkspace();
  const analytics = useResource(`seller-analytics:${seller.slug}`, () => sellerApi.analytics(seller.slug));
  return (
    <div className={styles.page}>
      <PageHeader title="Sales & analytics" description="Totals from your orders. These are sales figures, not payouts." />
      <section className={`${sellerCard} space-y-2`}>
        <h2 className="text-xl font-semibold">Order totals</h2>
        {analytics.loading ? <p role="status">Loading totals…</p> : analytics.error ? (
          <><p role="alert">{analytics.error}</p><button type="button" onClick={analytics.reload} className="underline">Try again</button></>
        ) : analytics.data && (
          <p>{analytics.data.orders} orders · {analytics.data.delivered} delivered · {analytics.data.cancelled} cancelled · {money(analytics.data.paidProductSubtotal)} in paid product sales</p>
        )}
      </section>
    </div>
  );
}
