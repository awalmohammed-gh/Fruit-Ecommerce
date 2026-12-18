/**
 * Seller listing states (Phase 9; "removed" and trusted sellers added in Phase 10): one word for where a listing stands, from its publication status (the seller's
 * choice) and its moderation status (GreenFarm's review), with the badge tone and a sentence explaining it.
 * Module: pages/seller/lib. Pure, no React (the Tone import is type-only), so tests/seller-navigation.test.ts runs it.
 * Used by: SellerProducts, SellerProductForm, SellerInventory.
 * Display only: whether shoppers see a listing is decided by the server (listingAvailability).
 */
import type { Tone } from "../../../components/admin/Badge";
import type { SellerListingState, SellerProduct } from "../../../frontApisRoute/vendors";

export interface ListingState { state: Exclude<SellerListingState, "all">; label: string; tone: Tone; explanation: string }

/**
 * Where a listing stands. Older GreenFarm records have neither status and count as live.
 * @param trusted the business is a trusted seller: its listings go live without review (Phase 10).
 */
export function listingState(product: Pick<SellerProduct, "publicationStatus" | "moderationStatus">, trusted = false): ListingState {
  // A removal outranks the seller's own choices: it can't be republished or restored.
  if (product.moderationStatus === "removed")
    return { state: "removed", label: "Removed by GreenFarm", tone: "danger", explanation: "GreenFarm took this listing out of the store. It can't be edited or published again." };
  if (product.publicationStatus === "archived")
    return { state: "archived", label: "Archived", tone: "neutral", explanation: "Removed from the store. Orders that include it keep their details." };
  if (product.publicationStatus === "draft")
    return { state: "draft", label: "Draft", tone: "neutral", explanation: trusted
      ? "Only your team can see it. Publish it to put it in the store."
      : "Only your team can see it. Publish it to send it to GreenFarm for review." };
  if (product.moderationStatus === "pending")
    return { state: "review", label: "In review", tone: "info", explanation: "GreenFarm is checking it. It goes live once approved." };
  if (product.moderationStatus === "rejected")
    return { state: "rejected", label: "Not approved", tone: "danger", explanation: "GreenFarm didn't approve it. Edit it to send it for review again." };
  return { state: "live", label: "Live", tone: "success", explanation: "Shoppers can find and buy it in the GreenFarm store." };
}

/** Tabs for the products page, in the order a seller works through them. */
export const LISTING_TABS: { value: SellerListingState; label: string }[] = [
  { value: "all", label: "All" },
  { value: "live", label: "Live" },
  { value: "review", label: "In review" },
  { value: "rejected", label: "Not approved" },
  { value: "draft", label: "Drafts" },
  { value: "archived", label: "Archived" },
  { value: "removed", label: "Removed" },
];

/** Reads ?listing= from the address, falling back to "all" for anything unknown. */
export function listingFromParam(value: string | null): SellerListingState {
  return LISTING_TABS.some(tab => tab.value === value) ? (value as SellerListingState) : "all";
}

/** The fields whose change sends a listing back to GreenFarm for review (mirrors moderatedFields on the server). */
export const REVIEWED_FIELDS = ["name", "description", "category", "unit", "image", "gallery", "storage", "isOrganic"] as const;
