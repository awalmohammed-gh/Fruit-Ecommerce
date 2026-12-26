/**
 * The storefront's selling link, shared by the header button, the account menu and the phone's Account page, so the user's
 * seller businesses are fetched once per page load. Module: components/navbar.
 *
 * Labels: "Become a Seller" (/sell, the landing page) when signed out or for a shopper with no business; "Seller
 * Application" (/sell/status, the status page) while their application is pending or turned down; "Seller Dashboard"
 * once a business is approved or suspended: straight to its workspace (/seller/:slug/overview) when there is one, or
 * the list of businesses (/seller) when there are several. While the check runs for a signed-in user, or if it fails,
 * "Sell on GreenFarm" opens /seller, which takes a seller to their dashboard and shows anyone else the right next step:
 * a seller who clicks before the answer arrives never lands on the landing page.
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
import { sellerDestination, type SellerStep } from "../../utils/sellerLink";

export interface SellerLink { name: string; path: string; icon: LucideIcon }
/** What useSellerLink returns: the link, and refresh() to check again. */
export interface Selling { link: SellerLink; refresh: () => void }

/** The label and icon for each step (where each step goes: utils/sellerLink.ts). */
const LABELS: Record<SellerStep, { name: string; icon: LucideIcon }> = {
  become: { name: "Become a Seller", icon: StoreIcon },
  application: { name: "Seller Application", icon: ClipboardListIcon },
  dashboard: { name: "Seller Dashboard", icon: LayoutDashboardIcon },
  // Signed in, businesses not known yet (or not loadable): /seller decides, so a seller still reaches their dashboard.
  home: { name: "Sell on GreenFarm", icon: StoreIcon },
};

/** The link for a visitor: signed in or not, and their businesses (undefined while unknown). */
export function sellerLinkFor(signedIn: boolean, vendors: Seller[] | undefined): SellerLink {
  const { step, path } = sellerDestination(signedIn, vendors);
  return { ...LABELS[step], path };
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
  return { link: sellerLinkFor(Boolean(user), businesses.data?.vendors), refresh: reload };
}
