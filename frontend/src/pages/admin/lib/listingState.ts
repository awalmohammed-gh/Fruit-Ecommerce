/**
 * The state a seller's listing is in, as one label and badge colour (Removed, Archived, Rejected, Draft, In review,
 * Live). Moved here from AdminMarketplaceProducts.tsx in Phase 14 so the seller page's Products tab says the same.
 * sellerHold: why a seller can't sell right now. Pure, no React.
 */
import type { Tone } from "../../../components/admin/Badge";
import type { ListingSeller, MarketplaceListing } from "../../../frontApisRoute/marketplaceListings";

export function listingState(listing: Pick<MarketplaceListing, "publicationStatus" | "moderationStatus">): { label: string; tone: Tone } {
  if (listing.moderationStatus === "removed") return { label: "Removed", tone: "danger" };
  if (listing.publicationStatus === "archived") return { label: "Archived", tone: "neutral" };
  if (listing.moderationStatus === "rejected") return { label: "Rejected", tone: "warning" };
  if (listing.publicationStatus === "draft") return { label: "Draft", tone: "neutral" };
  if (listing.moderationStatus === "pending") return { label: "In review", tone: "info" };
  return { label: "Live", tone: "success" };
}

/** Why a seller can't sell right now, if they can't (their listings then stay out of the store). */
export function sellerHold(seller: ListingSeller | null) {
  if (!seller) return "Seller record missing";
  if (seller.status !== "approved") return `Seller ${seller.status}`;
  if (seller.operationalStatus === "paused") return "Seller paused";
  return "";
}
