/**
 * Loads shared admin badge counts only for the operations granted to the current operator.
 * Phase 10: also the number of seller listings that need a look, waiting for review or reported by shoppers
 * (marketplaceListingsApi.summary), for operators with catalogue permission; the server checks that permission again on every request.
 * Sidebar badges: the waiting-work counts of the operator's own duties (GET /api/admin/overview/badges: vendor
 * applications, orders waiting for a rider, GreenFarm's orders to confirm, rider payments to check), kept current by
 * hooks/useLiveBadges.ts, together with the counts above, as utils/navBadges.ts views (what each means, urgent or not,
 * and the filtered page it opens). New notices on the bell also ask the counts above again.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { productsApi, type ProductStats } from "../../../frontApisRoute/products";
import { customersApi, type CustomerStats } from "../../../frontApisRoute/customers";
import { deliveryAdminApi } from "../../../frontApisRoute/delivery";
import { marketplaceListingsApi } from "../../../frontApisRoute/marketplaceListings";
import { useLowStockThreshold } from "./settings";
import { useAdminPreferences } from "../../../context/AdminPreferencesContext";
import { useResource } from "../../../hooks/useResource";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { adminCan } from "../../../frontApisRoute/auth";
import { platformAdminApi } from "../../../frontApisRoute/platformAdmin";
import { useLiveBadges } from "../../../hooks/useLiveBadges";
import { adminLive, DELIVERY_DUTIES, ORDER_DUTIES, PRODUCT_DUTIES, SELLER_DUTIES, useLiveChanges } from "../../../hooks/useLiveChanges";
import { adminBadgeViews, NEW_NOTICES_EVENT, type AdminBadgeKey, type BadgeView } from "../../../utils/navBadges";

interface AdminStats {
  products: ProductStats | null;
  customers: CustomerStats | null;
  /** Delivery partner applications waiting for review. */
  pendingApplications: number;
  /** Seller listings waiting for GreenFarm's review or reported by shoppers (Phase 10). */
  listingsToCheck: number;
  /** The sidebar badges this operator may see; a missing key shows nothing. */
  badges: Partial<Record<AdminBadgeKey, BadgeView>>;
  loading: boolean;
  error: string | null;
  /** Call after any change that affects counts (stock, products, customer status, application reviews, listing decisions). */
  refresh: (scope?: "products" | "customers" | "applications" | "listings") => void;
}
const AdminStatsContext = createContext<AdminStats | null>(null);

// Store-wide counts shared by the sidebar badges, dashboard and inventory screens.
export function AdminStatsProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const threshold = useLowStockThreshold();
  // The low-stock limit is a saved preference: wait for it rather than counting with the default first.
  const { loading: preferencesLoading } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const needsCustomers = /^\/admin\/(?:dashboard|customers|reports)\/?$/.test(pathname);
  const [hasOpenedCustomers, setHasOpenedCustomers] = useState(false);
  if (needsCustomers && !hasOpenedCustomers) setHasOpenedCustomers(true);
  // Every count is scoped to the operator: after a change of administrator the previous one's counts are never
  // shown, including counts the new administrator has no permission to load.
  const operator = admin?._id ?? null;
  const products = useResource(!preferencesLoading && adminCan(admin, "catalog:read", "catalog:write") ? `product-stats:${admin?._id}:${threshold}` : null, () => productsApi.stats(threshold), operator);
  const customers = useResource((needsCustomers || hasOpenedCustomers) && adminCan(admin, "customers:read", "customers:write") ? `customer-stats:${admin?._id}` : null, () => customersApi.stats(), operator);
  const applications = useResource(adminCan(admin, "delivery:read", "delivery:write") ? `pending-applications:${admin?._id}` : null, () => deliveryAdminApi.applications({ status: "Pending", limit: 1 }), operator);
  const listings = useResource(adminCan(admin, "catalog:read", "catalog:write") ? `listings-in-review:${admin?._id}` : null, () => marketplaceListingsApi.summary(), operator);
  // The newer counts are one request for every duty; the server answers only for the operator's own.
  const work = useLiveBadges(admin ? `admin-badges:${admin._id}` : null, platformAdminApi.badges, operator);
  // A new or changed order counts again within seconds, not at the next minute (hooks/useLiveChanges.ts).
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES) ? adminLive(operator) : null, "orders", work.reload);
  // New seller applications, and rider applications and deliveries, count again within seconds too.
  const { reload: reloadRiderApplications } = applications;
  useLiveChanges(adminCan(admin, ...SELLER_DUTIES) ? adminLive(operator) : null, "sellers", work.reload);
  useLiveChanges(adminCan(admin, ...DELIVERY_DUTIES) ? adminLive(operator) : null, "deliveries", () => { work.reload(); reloadRiderApplications(); });
  // A listing or stock change counts the products and the listings to review again.
  const { reload: reloadProductCounts } = products, { reload: reloadListingCounts } = listings;
  useLiveChanges(adminCan(admin, ...PRODUCT_DUTIES) ? adminLive(operator) : null, "products", () => { reloadProductCounts(); reloadListingCounts(); });
  const { reload: reloadProducts } = products, { reload: reloadApplications } = applications, { reload: reloadListings } = listings;
  // A new rider application, listing or sale arrives with a notice: count those again too.
  useEffect(() => {
    const again = () => { reloadProducts(); reloadApplications(); reloadListings(); };
    window.addEventListener(NEW_NOTICES_EVENT, again);
    return () => window.removeEventListener(NEW_NOTICES_EVENT, again);
  }, [reloadProducts, reloadApplications, reloadListings]);
  const refresh: AdminStats["refresh"] = (scope) => {
    if (!scope || scope === "products") products.reload();
    if (!scope || scope === "customers") customers.reload();
    if (!scope || scope === "applications") applications.reload();
    if (!scope || scope === "listings") listings.reload();
    work.reload();
  };
  const productStats = products.data?.stats ?? null, listingCounts = listings.data?.counts;
  const badges = adminBadgeViews(work.counts?.badges ?? null, {
    needsRestock: productStats?.needsRestock ?? 0, outOfStock: productStats?.outOfStock ?? 0,
    listingsInReview: listingCounts?.review ?? 0, listingsReported: listingCounts?.reported ?? 0,
    pendingApplications: applications.data?.counts.Pending ?? 0,
  });
  return (
    <AdminStatsContext.Provider value={{
      products: products.data?.stats ?? null, customers: customers.data?.stats ?? null,
      pendingApplications: applications.data?.counts.Pending ?? 0,
      listingsToCheck: (listings.data?.counts.review ?? 0) + (listings.data?.counts.reported ?? 0),
      badges,
      loading: products.loading || customers.loading || applications.loading,
      error: products.error ?? customers.error ?? applications.error, refresh,
    }}>
      {children}
    </AdminStatsContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAdminStats() {
  const context = useContext(AdminStatsContext);
  if (!context) throw new Error("useAdminStats must be used inside AdminStatsProvider");
  return context;
}
