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
 * Phase 15: each tab is its own component in pages/admin/components (VendorProductsTab, VendorOrdersTab,
 * VendorPerformanceTab, VendorActivityTab), mounted with key={vendorId} and scoped to the seller, so going back or
 * forward to another seller never shows (or acts on) the previous one's data, page or open order.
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
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeftIcon, ArrowUpRightIcon, StoreIcon, UsersIcon } from "lucide-react";
import Badge from "../../components/admin/Badge";
import { Tabs } from "../../components/admin/Filters";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import { adminCan } from "../../frontApisRoute/auth";
import { sellerStatusLabel, vendorReviewApi } from "../../frontApisRoute/vendors";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { sizedImage } from "../../utils/links";
import VendorProfile from "./components/VendorProfile";
import VendorProductsTab from "./components/VendorProductsTab";
import VendorOrdersTab from "./components/VendorOrdersTab";
import VendorPerformanceTab from "./components/VendorPerformanceTab";
import VendorActivityTab from "./components/VendorActivityTab";
import { SELLER_TONE } from "./lib/sellerStatus";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminVendorDetail.module.css";

type Tab = "profile" | "products" | "orders" | "performance" | "activity";

export default function AdminVendorDetail() {
  const { vendorId = "" } = useParams();
  const { admin } = useAdminAuth();
  const [params, setParams] = useSearchParams();
  // Scoped to the seller: going back or forward to another seller never shows this one's profile, so Suspend
  // and Reinstate always act on the seller whose name is on screen.
  const detail = useResource(`vendor-review:${vendorId}`, () =>
    vendorReviewApi.detail(vendorId),
    vendorId || null,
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
          key={vendorId}
          id={vendorId}
          detail={detail}
          onChanged={() => undefined}
        />
      )}
      {tab === "products" && (
        <VendorProductsTab
          key={vendorId}
          vendorId={vendorId}
          page={page}
          onPage={(next) => show("products", next)}
        />
      )}
      {tab === "orders" && (
        <VendorOrdersTab
          key={vendorId}
          vendorId={vendorId}
          page={page}
          onPage={(next) => show("orders", next)}
        />
      )}
      {tab === "performance" && <VendorPerformanceTab key={vendorId} vendorId={vendorId} />}
      {tab === "activity" && <VendorActivityTab key={vendorId} vendorId={vendorId} />}
      <p className={styles.note}>
        <UsersIcon aria-hidden="true" /> Opening this seller's private details,
        orders and performance is recorded in their activity and on the Audit
        Logs.
      </p>
    </div>
  );
}
