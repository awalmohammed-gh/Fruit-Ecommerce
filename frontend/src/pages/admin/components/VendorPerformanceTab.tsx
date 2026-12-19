/**
 * VendorPerformanceTab: the Performance tab of the admin seller page (/admin/vendors/:vendorId?tab=performance).
 * Phase 15, taken out of pages/admin/AdminVendorDetail.tsx. Module: pages/admin/components.
 *
 * Gross sales (cancelled orders left out; GreenFarm charges sellers no commission), orders, average order, rating,
 * delivered and cancellation rates, time to confirm, reported listings and orders by status. All figures are the
 * server's (services/vendorPerformance.ts). Props: vendorId.
 * API: GET /api/admin/vendors/:vendorId/performance, which records "platform-vendor-performance-viewed".
 */
import { BanknoteIcon, ClockIcon, FlagIcon, PackageIcon, ShoppingBagIcon, StarIcon, XCircleIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import StatCard from "../../../components/admin/StatCard";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import { platformAdminApi } from "../../../frontApisRoute/platformAdmin";
import { useResource } from "../../../hooks/useResource";
import { money, number } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../AdminVendorDetail.module.css";

/** A rate, or a dash when there is nothing to work it out from yet. */
const percent = (value: number | null) => (value === null ? "—" : `${value}%`);

/** Sales, orders and service figures. */
export default function VendorPerformanceTab({ vendorId }: { vendorId: string }) {
  const result = useResource(`vendor-performance:${vendorId}`, () =>
    platformAdminApi.vendorPerformance(vendorId),
    vendorId,
  );
  if (result.error && !result.data)
    return <ErrorState message={result.error} onRetry={result.reload} />;
  if (!result.data) return <LoadingState label="Loading performance" />;
  const { orders, sales, fulfilment, catalogue, customers } =
    result.data.performance;
  return (
    <div className={styles.stack}>
      <div className={ui.statGrid}>
        <StatCard
          label="Gross sales"
          value={money(sales.grossSales)}
          icon={BanknoteIcon}
          note={`${money(sales.last30Days)} in the last 30 days`}
        />
        <StatCard
          label="Orders"
          value={number(orders.total)}
          icon={ShoppingBagIcon}
          note={`${number(orders.last30Days)} in the last 30 days · ${number(orders.open)} open`}
        />
        <StatCard
          label="Average order"
          value={money(sales.averageOrderValue)}
          icon={PackageIcon}
          note={`${number(customers)} ${customers === 1 ? "customer" : "customers"}`}
        />
        <StatCard
          label="Rating"
          value={
            catalogue.reviewCount ? `${catalogue.rating} / 5` : "No reviews"
          }
          icon={StarIcon}
          note={`${number(catalogue.reviewCount)} reviews · ${number(catalogue.liveListings)} live listings`}
        />
      </div>
      <div className={ui.statGrid}>
        <StatCard
          label="Delivered"
          value={percent(fulfilment.deliveredRate)}
          icon={ShoppingBagIcon}
          note={`of ${number(fulfilment.finished)} finished orders`}
        />
        <StatCard
          label="Cancelled"
          value={percent(fulfilment.cancellationRate)}
          icon={XCircleIcon}
          tone={
            (fulfilment.cancellationRate ?? 0) >= 20 ? "warning" : "default"
          }
          note={`${number(fulfilment.cancelledBySeller)} cancelled by the seller`}
        />
        <StatCard
          label="Time to confirm"
          value={
            fulfilment.averageConfirmHours === null
              ? "—"
              : `${fulfilment.averageConfirmHours} h`
          }
          icon={ClockIcon}
          note="Average, from order to the seller's confirmation"
        />
        <StatCard
          label="Reported listings"
          value={number(catalogue.reportedListings)}
          icon={FlagIcon}
          tone={catalogue.reportedListings ? "warning" : "default"}
          note="With open shopper reports"
        />
      </div>
      <Panel title="Orders by status">
        <dl className={styles.statuses}>
          {Object.entries(orders.byStatus).map(([status, count]) => (
            <div key={status}>
              <dt>{status}</dt>
              <dd>{number(count)}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <p className={styles.note}>
        Sales are order totals with cancelled orders left out. GreenFarm charges
        sellers no commission. Opening these figures is recorded in the seller's
        activity.
      </p>
    </div>
  );
}
