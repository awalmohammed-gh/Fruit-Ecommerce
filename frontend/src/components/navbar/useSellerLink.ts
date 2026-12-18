/**
 * The storefront's selling link, shared by the header button and the account menu (desktop and phone), so the user's
 * seller businesses are fetched once per page load. Module: components/navbar.
 *
 * Labels: "Become a Seller" (/sell) when signed out, while the check runs, or for a shopper with no business;
 * "Seller Application" (/seller) while their application is pending or was turned down; "Seller Dashboard" (/seller)
 * once a business is approved or suspended. If the check fails, "Sell on GreenFarm" opens /seller, which shows each
 * user the right next step.
 *
 * Hooks: useResource (sellerApi.mine, GET /api/vendors/mine, only when signed in), useLocation (checks again on
 * entering the seller pages, where an application is sent or its status changes). refresh() checks again on demand
 * (the account menu calls it on each open); the current label stays until the answer arrives.
 *
 * Security: display only. The server lists only the signed-in user's own memberships, and the seller workspace
 * checks membership on every request.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ClipboardListIcon, LayoutDashboardIcon, StoreIcon, type LucideIcon } from "lucide-react";
import { useResource } from "../../hooks/useResource";
import { sellerApi, type Seller } from "../../frontApisRoute/vendors";
import type { AuthUser } from "../../context/CustomerAuthContext";

export interface SellerLink { name: string; path: string; icon: LucideIcon }

const becomeSeller: SellerLink = { name: "Become a Seller", path: "/sell", icon: StoreIcon };

/** The link for the user's businesses: [] for none (or signed out), undefined when they couldn't be loaded. */
export function sellerLinkFor(vendors: Seller[] | undefined): SellerLink {
  if (!vendors) return { name: "Sell on GreenFarm", path: "/seller", icon: StoreIcon };
  if (vendors.some((vendor) => vendor.status === "approved" || vendor.status === "suspended"))
    return { name: "Seller Dashboard", path: "/seller", icon: LayoutDashboardIcon };
  if (vendors.length) return { name: "Seller Application", path: "/seller", icon: ClipboardListIcon };
  return becomeSeller;
}

/** The selling link for the signed-in user (or the default when signed out), and a way to check again. */
export function useSellerLink(user: AuthUser | null) {
  const { pathname } = useLocation();
  const businesses = useResource(user ? `nav-seller-businesses:${user._id}` : null, sellerApi.mine);
  const { reload } = businesses;
  // Entering the seller pages (after applying, or to check on an application) refreshes the label. The first render
  // is skipped: the initial request is already on its way.
  const inSellerArea = pathname === "/sell" || pathname.startsWith("/seller");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (inSellerArea && user) reload();
  }, [inSellerArea, user, reload]);

  // useResource keeps the last answer while a new one loads; after a switch of account it would be the previous
  // account's, so an answer is only used once it has arrived for this user.
  const [answeredFor, setAnsweredFor] = useState<string | null>(null);
  if (user && !businesses.loading && (businesses.data || businesses.error) && answeredFor !== user._id) setAnsweredFor(user._id);
  const answered = user !== null && answeredFor === user._id;

  let link = becomeSeller;
  if (answered && businesses.data) link = sellerLinkFor(businesses.data.vendors);
  else if (answered && businesses.error) link = sellerLinkFor(undefined);
  return { link, refresh: reload };
}
