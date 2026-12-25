/**
 * Seller activity wording (Phase 9): turns an audit event from the vendor activity log into a sentence for the
 * overview's "Recent activity" panel. Module: pages/seller/lib. Pure, no React; used by SellerOverview.
 * The events come from GET /api/vendors/:slug/overview, already limited to this business.
 * Phase 14: wording for GreenFarm opening the business's orders or performance figures in the admin.
 */
import type { SellerActivity } from "../../../frontApisRoute/vendors";

const ACTIVITY: Record<string, string> = {
  created: "Business created",
  "status-changed": "Business status changed",
  "profile-updated": "Business profile updated",
  "member-invited": "Team member invited",
  "member-invitation-cancelled": "Team invitation cancelled",
  "member-granted": "Team member added",
  "member-revoked": "Team member removed",
  "member-updated": "Team member's access changed",
  "product-created": "Listing added",
  "product-updated": "Listing updated",
  "product-moderated": "Listing reviewed by GreenFarm",
  "product-archived": "Listing archived",
  "trust-changed": "Trusted seller status changed",
  "settings-updated": "Settings updated",
  "order-updated": "Order updated",
  "preorder-arrival": "Pre-ordered goods recorded",
  "preorder-date-changed": "Expected date of a pre-order changed",
  "preorders-suspended": "GreenFarm stopped new pre-orders",
  "preorders-allowed": "GreenFarm allowed pre-orders again",
  "platform-vendor-inspected": "GreenFarm reviewed your business details",
  "platform-vendor-orders-viewed": "GreenFarm viewed your orders",
  "platform-vendor-performance-viewed": "GreenFarm viewed your performance figures",
  "resubmitted": "Application resubmitted for review",
  "platform-document-viewed": "GreenFarm viewed a verification document",
  "promotion-included": "Listing included in a GreenFarm promotion",
  "promotion-removed": "Listing taken out of a GreenFarm promotion",
  "platform-order-created": "GreenFarm placed an order for a customer",
  "platform-order-inspected": "GreenFarm viewed an order",
  "platform-order-status": "GreenFarm updated an order",
  "platform-order-refunded": "GreenFarm refunded a customer",
  "payout-details-changed": "Payment details changed",
  "withdrawal-requested": "Withdrawal requested",
  "withdrawal-stopped": "Withdrawal request taken back",
  "agreements-accepted": "Seller agreements accepted",
  "platform-order-rider-notice": "GreenFarm notified a rider",
  "platform-order-handover": "Order handed to a GreenFarm rider",
  "platform-delivery-assigned": "Delivery rider assigned",
  "platform-delivery-inspected": "GreenFarm checked a delivery",
  "platform-delivery-completed": "GreenFarm completed a delivery with the customer",
};

/** One line of the activity feed: what happened, to which listing, and the outcome where there is one. */
export function activityText(event: SellerActivity) {
  const what = ACTIVITY[event.action] ?? "Business activity";
  const detail =
    event.action === "product-moderated" && event.moderationStatus
      ? ` (${event.moderationStatus})`
      : event.action === "status-changed" && event.status
        ? ` (${event.status})`
        : event.action === "trust-changed" && event.trusted !== undefined
          ? event.trusted ? " (now trusted: listings go live without review)" : " (listings are reviewed again)"
          : "";
  // GreenFarm's stated reason (Phase 10), e.g. why a listing was removed. A promotion's reason is the campaign itself
  // (Phase 10 step 5), so it reads as "... : Mangoes (GreenFarm campaign “Fruit Week”, 18 Dec 2026 to 25 Dec 2026)".
  const promotion = event.action === "promotion-included" || event.action === "promotion-removed";
  // A listing update's reason is what changed in its selling options ("5kg bag: stock 10 to 8").
  const reason = !event.reason ? "" : promotion || event.action === "product-updated" || event.action.startsWith("preorder-") ? ` (${event.reason})` : `. Reason: ${event.reason}`;
  return event.productName
    ? `${what}: ${event.productName}${detail}${reason}`
    : `${what}${detail}${reason}`;
}
