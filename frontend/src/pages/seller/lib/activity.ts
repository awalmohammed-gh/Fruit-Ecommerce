/**
 * Seller activity wording (Phase 9): turns an audit event from the vendor activity log into a sentence for the
 * overview's "Recent activity" panel. Module: pages/seller/lib. Pure, no React; used by SellerOverview.
 * The events come from GET /api/vendors/:slug/overview, already limited to this business.
 */
import type { SellerActivity } from "../../../frontApisRoute/vendors";

const ACTIVITY: Record<string, string> = {
  created: "Business created",
  "status-changed": "Business status changed",
  "profile-updated": "Business profile updated",
  "member-invited": "Team member invited",
  "member-granted": "Team member added",
  "member-revoked": "Team member removed",
  "member-updated": "Team member's access changed",
  "product-created": "Listing added",
  "product-updated": "Listing updated",
  "product-moderated": "Listing reviewed by GreenFarm",
  "settings-updated": "Settings updated",
  "order-updated": "Order updated",
  "platform-vendor-inspected": "GreenFarm reviewed your business details",
  "platform-order-inspected": "GreenFarm viewed an order",
  "platform-order-status": "GreenFarm updated an order",
  "platform-order-rider-notice": "GreenFarm notified a rider",
  "platform-order-handover": "Order handed to a GreenFarm rider",
  "platform-delivery-assigned": "Delivery rider assigned",
  "platform-delivery-inspected": "GreenFarm checked a delivery",
};

/** One line of the activity feed: what happened, to which listing, and the outcome where there is one. */
export function activityText(event: SellerActivity) {
  const what = ACTIVITY[event.action] ?? "Business activity";
  const detail =
    event.action === "product-moderated" && event.moderationStatus
      ? ` (${event.moderationStatus})`
      : event.action === "status-changed" && event.status
        ? ` (${event.status})`
        : "";
  return event.productName
    ? `${what}: ${event.productName}${detail}`
    : `${what}${detail}`;
}
