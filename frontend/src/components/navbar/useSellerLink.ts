/**
 * The storefront's selling link, shared by the header button, the account menu and the phone's Account page, so the user's
 * seller businesses are fetched once per page load. Module: components/navbar.
 *
 * Labels: "Become a Seller" (/sell) when signed out, while the check runs, or for a shopper with no business;
 * "Seller Application" (/sell/status, the status page) while their application is pending or turned down; "Seller Dashboard" (/seller)
 * once a business is approved or suspended. If the check fails, "Sell on GreenFarm" opens /seller, which shows each
 * user the right next step.
 *
 * Hooks: useResource (sellerApi.mine, GET /api/vendors/mine, only when signed in), useLocation (checks again on
 * entering the seller pages, where an application is sent or its status changes). refresh() checks again on demand
 * (the account menu and the Account page call it on each open); the current label stays until the answer arrives.
 *
 * It also says which stores are the visitor's own, so looking at their own paid boosts isn't counted (hooks/useBoostCount.ts).
 *
 * Security: display only. The server lists only the signed-in user's own memberships, and the seller workspace
 * checks membership on every request.
 */
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { ClipboardListIcon, LayoutDashboardIcon, StoreIcon, type LucideIcon } from "lucide-react";
import { setOwnStores } from "../../hooks/useBoostCount";
import { useResource } from "../../hooks/useResource";
import { sellerApi, type Seller } from "../../frontApisRoute/vendors";
import type { AuthUser } from "../../context/CustomerAuthContext";

export interface SellerLink { name: string; path: string; icon: LucideIcon }
/** What useSellerLink returns: the link, and refresh() to check again. */
export interface Selling { link: SellerLink; refresh: () => void }

const becomeSeller: SellerLink = { name: "Become a Seller", path: "/sell", icon: StoreIcon };

/** The link for the user's businesses: [] for none (or signed out), undefined when they couldn't be loaded. */
export function sellerLinkFor(vendors: Seller[] | undefined): SellerLink {
  if (!vendors) return { name: "Sell on GreenFarm", path: "/seller", icon: StoreIcon };
  if (vendors.some((vendor) => vendor.status === "approved" || vendor.status === "suspended"))
    return { name: "Seller Dashboard", path: "/seller", icon: LayoutDashboardIcon };
  if (vendors.length) return { name: "Seller Application", path: "/sell/status", icon: ClipboardListIcon };
  return becomeSeller;
}

/** The selling link for the signed-in user (or the default when signed out), and a way to check again. */
export function useSellerLink(user: AuthUser | null): Selling {
  const { pathname } = useLocation();
  // Scoped to the user (Phase 15): after a switch of account the previous account's businesses are never used,
  // and while signed out nothing is.
  const businesses = useResource(user ? `nav-seller-businesses:${user._id}` : null, sellerApi.mine, user?._id ?? null);
  const { reload } = businesses;
  // Entering the seller pages (after applying, or to check on an application) refreshes the label. The first render
  // is skipped: the initial request is already on its way.
  const inSellerArea = pathname.startsWith("/sell");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (inSellerArea && user) reload();
  }, [inSellerArea, user, reload]);

  const own = businesses.data?.vendors;
  useEffect(() => { setOwnStores(own?.map((vendor) => vendor.slug) ?? []); }, [own]);

  // data is only ever this user's answer (the scope); error only belongs to this user's current request.
  let link = becomeSeller;
  if (businesses.data) link = sellerLinkFor(businesses.data.vendors);
  else if (user && businesses.error) link = sellerLinkFor(undefined);
  return { link, refresh: reload };
}
