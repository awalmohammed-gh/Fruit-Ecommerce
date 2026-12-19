/**
 * Admin seller page (/admin/vendors/:vendorId, Phase 14): one independent seller in one place, with tabs:
 * - Profile: business and private contact details, verification documents and the decisions (approve, reject,
 *   suspend, reinstate, trusted seller), from components/VendorProfile.tsx;
 * - Products: the seller's listings in every state, each opening the review panel on Vendors Products;
 * - Orders: the seller's orders, each opening the usual order details;
 * - Performance: sales, orders, delivered and cancellation rates, confirmation time, rating and open reports;
 * - Activity: the seller's activity log (its team's actions and GreenFarm's), newest 100.
 * Each tab appears only with the permission it needs (Products: catalogue; Orders: orders; Activity: audit log); the
 * server checks the same permissions on every request.
 *
 * State: the tab is in the URL (?tab=), and the Products and Orders page numbers too. Hooks: useParams,
 * useSearchParams, useAdminAuth, useResource (the seller's details, loaded once for the header and the Profile tab).
 * API calls: vendorReviewApi.detail, marketplaceListingsApi.list, adminOrdersApi.list (with ?vendor),
 * platformAdminApi.vendorPerformance and vendorActivity. Loading, error and empty states on every tab.
 *
 * Auditing: opening the page records "platform-vendor-inspected" (private details), the Orders tab
 * "platform-vendor-orders-viewed" and the Performance tab "platform-vendor-performance-viewed" in the seller's
 * activity log, all written by the server. GreenFarm's own store has no page here (it is managed from Products).
 */
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  BanknoteIcon,
  ClockIcon,
  FlagIcon,
  PackageIcon,
  ShoppingBagIcon,
  StarIcon,
  StoreIcon,
  UsersIcon,
  XCircleIcon,
} from "lucide-react";
import Panel from "../../components/admin/Panel";
import Badge from "../../components/admin/Badge";
import { OrderStatusBadge, PaymentBadge } from "../../components/admin/Badge";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Pagination from "../../components/admin/Pagination";
import StatCard from "../../components/admin/StatCard";
import Thumb from "../../components/admin/Thumb";
import { Tabs } from "../../components/admin/Filters";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/States";
import { adminCan } from "../../frontApisRoute/auth";
import {
  sellerStatusLabel,
  vendorReviewApi,
} from "../../frontApisRoute/vendors";
import {
  marketplaceListingsApi,
  type MarketplaceListing,
} from "../../frontApisRoute/marketplaceListings";
import { adminOrdersApi } from "../../frontApisRoute/orders";
import {
  platformAdminApi,
  type VendorActivityEvent,
} from "../../frontApisRoute/platformAdmin";
import type { Order } from "../../types";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { activityText } from "../seller/lib/activity";
import { orderStatusLabel } from "../../utils/delivery";
import { sizedImage } from "../../utils/links";
import VendorProfile from "./components/VendorProfile";
import OrderDetailsModal from "./components/OrderDetailsModal";
import { SELLER_TONE } from "./lib/sellerStatus";
import { listingState } from "./lib/listingState";
import { date, money, number } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminVendorDetail.module.css";

type Tab = "profile" | "products" | "orders" | "performance" | "activity";
const PAGE = 20;
const percent = (value: number | null) => (value === null ? "—" : `${value}%`);

/** The seller's listings in every state. */
function ProductsTab({
  vendorId,
  page,
  onPage,
}: {
  vendorId: string;
  page: number;
  onPage: (page: number) => void;
}) {
  const listings = useResource(`vendor-listings:${vendorId}:${page}`, () =>
    marketplaceListingsApi.list({
      vendor: vendorId,
      state: "all",
      page,
      limit: PAGE,
    }),
  );
  const columns: Column<MarketplaceListing>[] = [
    {
      key: "product",
      header: "Listing",
      primary: true,
      render: (row) => (
        <span className={styles.product}>
          <Thumb src={sizedImage(row.image, 88)} alt="" />
          <span>
            {row.name}
            <small>{row.unit}</small>
          </span>
        </span>
      ),
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      render: (row) => money(row.price),
    },
    {
      key: "stock",
      header: "Stock",
      align: "right",
      render: (row) => number(row.stock),
    },
    {
      key: "state",
      header: "State",
      render: (row) => {
        const state = listingState(row);
        return <Badge tone={state.tone}>{state.label}</Badge>;
      },
    },
    {
      key: "reports",
      header: "Reports",
      align: "right",
      render: (row) =>
        row.openReports ? (
          <span className={styles.reported}>
            <FlagIcon aria-hidden="true" />
            {row.openReports}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "open",
      header: "",
      render: (row) => (
        <Link
          className={styles.textLink}
          to={`/admin/marketplace/products?vendor=${vendorId}&state=all&review=${row._id}`}
        >
          Review
        </Link>
      ),
    },
  ];
  return (
    <Panel
      flush
      title="Products"
      description="Every listing this seller has made, in any state. Open one to review it."
    >
      <DataTable
        label="Seller's listings"
        columns={columns}
        rows={listings.data?.products ?? null}
        rowKey={(row) => row._id}
        loading={listings.loading}
        error={listings.error}
        onRetry={listings.reload}
        rowTone={(row) =>
          row.moderationStatus === "removed" ? "danger" : undefined
        }
        empty={{
          icon: PackageIcon,
          title: "No listings yet",
          text: "Listings appear here once the seller adds them.",
        }}
      />
      {listings.data && (
        <Pagination
          page={page}
          totalPages={listings.data.pagination.totalPages}
          total={listings.data.pagination.total}
          pageSize={PAGE}
          noun="listings"
          onChange={onPage}
        />
      )}
    </Panel>
  );
}

/** The seller's orders, each opening the usual order details. */
function OrdersTab({
  vendorId,
  page,
  onPage,
}: {
  vendorId: string;
  page: number;
  onPage: (page: number) => void;
}) {
  const orders = useResource(`vendor-orders:${vendorId}:${page}`, () =>
    adminOrdersApi.list({ vendor: vendorId, page, limit: PAGE }),
  );
  const [viewing, setViewing] = useState<Order | null>(null);
  const columns: Column<Order>[] = [
    {
      key: "number",
      header: "Order",
      primary: true,
      render: (row) => (
        <button
          type="button"
          className={styles.textLink}
          onClick={() => setViewing(row)}
        >
          #{row.number}
        </button>
      ),
    },
    { key: "date", header: "Placed", render: (row) => date(row.createdAt) },
    { key: "customer", header: "Customer", render: (row) => row.customer.name },
    {
      key: "total",
      header: "Total",
      align: "right",
      render: (row) => (
        <span className={styles.total}>
          {money(row.total)}
          <PaymentBadge paid={row.isPaid} />
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <OrderStatusBadge status={orderStatusLabel(row)} compact />
      ),
    },
  ];
  return (
    <Panel
      flush
      title="Orders"
      description="This seller's orders, newest first. Opening this list is recorded in the seller's activity."
    >
      <DataTable
        label="Seller's orders"
        columns={columns}
        rows={orders.data?.orders ?? null}
        rowKey={(row) => row._id}
        loading={orders.loading}
        error={orders.error}
        onRetry={orders.reload}
        empty={{
          icon: ShoppingBagIcon,
          title: "No orders yet",
          text: "Orders appear here once shoppers buy from this seller.",
        }}
      />
      {orders.data && (
        <Pagination
          page={page}
          totalPages={orders.data.pagination.totalPages}
          total={orders.data.pagination.total}
          pageSize={PAGE}
          noun="orders"
          onChange={onPage}
        />
      )}
      {viewing && (
        <OrderDetailsModal
          order={viewing}
          onClose={() => setViewing(null)}
          onChange={(next) => {
            setViewing(next);
            orders.reload();
          }}
        />
      )}
    </Panel>
  );
}

/** Sales, orders and service figures. */
function PerformanceTab({ vendorId }: { vendorId: string }) {
  const result = useResource(`vendor-performance:${vendorId}`, () =>
    platformAdminApi.vendorPerformance(vendorId),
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

/** The seller's activity log, newest first. */
function ActivityTab({ vendorId }: { vendorId: string }) {
  const result = useResource(`vendor-activity:${vendorId}`, () =>
    platformAdminApi.vendorActivity(vendorId),
  );
  if (result.error && !result.data)
    return <ErrorState message={result.error} onRetry={result.reload} />;
  if (!result.data) return <LoadingState label="Loading activity" />;
  if (!result.data.activity.length)
    return (
      <Panel>
        <EmptyState icon={ClockIcon} title="No activity yet" />
      </Panel>
    );
  const who = (event: VendorActivityEvent) =>
    event.actor.includes("@") ? event.actor : "Seller team";
  return (
    <Panel
      flush
      title="Activity"
      description="The newest 100 events: the seller team's actions and GreenFarm's."
    >
      <ol className={styles.activity}>
        {result.data.activity.map((event) => (
          <li key={event._id}>
            <span>{activityText(event)}</span>
            <span className={styles.meta}>
              {who(event)} ·{" "}
              <time dateTime={event.createdAt}>
                {date(event.createdAt, true)}
              </time>
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export default function AdminVendorDetail() {
  const { vendorId = "" } = useParams();
  const { admin } = useAdminAuth();
  const [params, setParams] = useSearchParams();
  const detail = useResource(`vendor-review:${vendorId}`, () =>
    vendorReviewApi.detail(vendorId),
  );
  const tabs: { value: Tab; label: string }[] = [
    { value: "profile", label: "Profile" },
    ...(adminCan(admin, "catalog:read", "catalog:write")
      ? [{ value: "products" as const, label: "Products" }]
      : []),
    ...(adminCan(admin, "orders:read", "orders:write")
      ? [{ value: "orders" as const, label: "Orders" }]
      : []),
    { value: "performance", label: "Performance" },
    ...(adminCan(admin, "activity:read")
      ? [{ value: "activity" as const, label: "Activity" }]
      : []),
  ];
  const tab =
    tabs.find((entry) => entry.value === params.get("tab"))?.value ?? "profile";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const show = (next: Tab, nextPage = 1) =>
    setParams({
      ...(next !== "profile" && { tab: next }),
      ...(nextPage > 1 && { page: String(nextPage) }),
    });

  if (!adminCan(admin, "vendors:read", "vendors:manage")) {
    return (
      <EmptyState
        icon={StoreIcon}
        title="You can't view sellers"
        text="This needs the sellers permission. Ask the super admin if you need it."
      />
    );
  }
  if (detail.errorStatus === 404 || detail.errorStatus === 400) {
    return (
      <EmptyState
        icon={StoreIcon}
        title="Seller not found"
        text="This seller doesn't exist, or it is GreenFarm's own store (managed from Products)."
        action={
          <Link to="/admin/vendors" className={`${ui.button} ${ui.secondary}`}>
            All vendors
          </Link>
        }
      />
    );
  }
  if (detail.error && !detail.data)
    return <ErrorState message={detail.error} onRetry={detail.reload} />;
  if (!detail.data) return <LoadingState label="Loading the seller" />;
  const vendor = detail.data.vendor;

  return (
    <div className={styles.page}>
      <Link to="/admin/vendors" className={styles.back}>
        <ArrowLeftIcon aria-hidden="true" />
        All vendors
      </Link>
      <header className={styles.header}>
        <span className={styles.logo}>
          {vendor.logo ? (
            <img
              src={sizedImage(vendor.logo, 112)}
              alt=""
              width={56}
              height={56}
            />
          ) : (
            <StoreIcon aria-hidden="true" />
          )}
        </span>
        <div className={styles.heading}>
          <h1>{vendor.name}</h1>
          <p>
            <Badge tone={SELLER_TONE[vendor.status]}>
              {sellerStatusLabel[vendor.status]}
            </Badge>
            {vendor.trustedSeller && <Badge tone="info">Trusted seller</Badge>}
            <span>{vendor.location || "Location unavailable"}</span>
            {vendor.businessCategory && <span>{vendor.businessCategory}</span>}
          </p>
        </div>
        {vendor.status === "approved" && (
          <a
            href={`/vendors/${vendor.slug}`}
            target="_blank"
            rel="noreferrer"
            className={`${ui.button} ${ui.secondary}`}
          >
            View store <ArrowUpRightIcon aria-hidden="true" />
          </a>
        )}
      </header>
      <Tabs
        label="Seller sections"
        value={tab}
        onChange={(value) => show(value)}
        tabs={tabs}
      />
      {tab === "profile" && (
        <VendorProfile
          id={vendorId}
          detail={detail}
          onChanged={() => undefined}
        />
      )}
      {tab === "products" && (
        <ProductsTab
          vendorId={vendorId}
          page={page}
          onPage={(next) => show("products", next)}
        />
      )}
      {tab === "orders" && (
        <OrdersTab
          vendorId={vendorId}
          page={page}
          onPage={(next) => show("orders", next)}
        />
      )}
      {tab === "performance" && <PerformanceTab vendorId={vendorId} />}
      {tab === "activity" && <ActivityTab vendorId={vendorId} />}
      <p className={styles.note}>
        <UsersIcon aria-hidden="true" /> Opening this seller's private details,
        orders and performance is recorded in their activity and on the Audit
        Logs.
      </p>
    </div>
  );
}
