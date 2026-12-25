/**
 * Wording for the platform audit log (Phase 14): turns an audit entry (frontApisRoute/platformAdmin.ts) into a title
 * ("Suspended a seller", "Opened a seller's orders"…) and a detail line (the reason, the document or the new
 * permission state). Pure, no React. Used by AdminAuditLog.tsx and the dashboard's Recent activity panel.
 */
import type { AuditEntry, AuditKind } from "../../../frontApisRoute/platformAdmin";

export const AUDIT_KIND_LABEL: Record<AuditKind, string> = {
  sellers: "Seller", listings: "Listing", access: "Access", applications: "Application", administrators: "Admin", operations: "Store",
};

const SELLER_STATUS: Record<string, string> = {
  approved: "Approved a seller", rejected: "Rejected a seller", suspended: "Suspended a seller", pending: "Reopened a seller's application",
};
const TITLES: Record<string, string> = {
  created: "Added a seller",
  "trust-changed": "Changed trusted-seller status",
  "preorders-suspended": "Stopped a seller's new pre-orders",
  "preorders-allowed": "Allowed a seller's pre-orders again",
  "member-granted": "Gave a person access to a seller",
  "member-revoked": "Removed a person from a seller",
  "member-updated": "Changed a person's seller access",
  "product-moderated": "Reviewed a listing",
  "promotion-included": "Put a listing in a promotion",
  "promotion-removed": "Took a listing out of a promotion",
  "platform-vendor-inspected": "Opened a seller's private details",
  "platform-document-viewed": "Opened a verification document",
  "platform-vendor-orders-viewed": "Opened a seller's orders",
  "platform-vendor-performance-viewed": "Opened a seller's performance",
  "platform-order-created": "Placed a seller's order for a customer",
  "platform-order-inspected": "Opened a seller's order",
  "platform-order-refunded": "Refunded a seller's order",
  "platform-order-status": "Changed a seller's order status",
  "platform-order-rider-notice": "Sent a no-rider notice",
  "platform-order-handover": "Handed an order to the customer's rider",
  "platform-delivery-assigned": "Assigned a rider",
  "platform-delivery-inspected": "Opened a delivery",
  "application-review-started": "Started reviewing an application",
  "application-changes-requested": "Asked an applicant for changes",
  "application-approved": "Approved an application",
  "application-rejected": "Rejected an application",
  "application-reopened": "Reopened an application",
  "application-document-viewed": "Opened an application document",
  "administrator-created": "Added an administrator",
  "administrator-changed": "Changed an administrator's access",
  "administrator-credentials-reset": "Reset an administrator's password",
  "administrator-sessions-revoked": "Signed an administrator out everywhere",
  // Phase 17: operations outside the seller area.
  "customer-viewed": "Opened a customer's account",
  "customer-status-changed": "Changed a customer's account status",
  "catalogue-product-created": "Added a GreenFarm product",
  "catalogue-product-updated": "Changed a GreenFarm product",
  "catalogue-product-deleted": "Deleted a GreenFarm product",
  "category-created": "Added a category",
  "category-updated": "Changed a category",
  "category-deleted": "Deleted a category",
  "content-saved": "Changed the storefront content",
  "banner-created": "Added a banner",
  "banner-updated": "Changed a banner",
  "banner-status-changed": "Showed or hid a banner",
  "banner-deleted": "Deleted a banner",
  "partner-application-reviewed": "Decided on a delivery partner",
  "partner-activation-code-issued": "Issued a partner activation code",
  "order-created": "Placed an order for a customer",
  "order-inspected": "Opened an order",
  "order-status-changed": "Changed an order's status",
  "order-rider-notice": "Sent a no-rider notice",
  "order-handover": "Handed an order to the customer's rider",
  "delivery-assigned": "Assigned a rider",
  "delivery-inspected": "Opened a delivery",
  "platform-delivery-completed": "Completed a delivery without the code",
  "delivery-completed-without-code": "Completed a delivery without the code",
  "rider-cash-hand-in": "Counted a rider's cash",
  "mobile-money-checked": "Checked a mobile money payment",
  "rider-payment-settings-saved": "Changed the payment settings",
  "rider-shortage-settled": "Settled a rider's missing cash",
  "order-refunded": "Gave a refund",
  "finance-settings-saved": "Changed the tax and money settings",
  "commission-rate-saved": "Changed a percentage",
  "delivery-over-cash-limit": "Gave an order to a rider at the cash limit",
  "seller-payout-started": "Started paying a seller",
  "seller-payout-approved": "Approved a payment to a seller",
  "seller-charge-approved": "Approved charging a seller for a refund",
  "seller-charge-declined": "Let GreenFarm pay a refund instead of the seller",
  "seller-payout-paid": "Paid a seller",
  "seller-payout-cancelled": "Cancelled a payment to a seller",
  "seller-withdrawal-refused": "Refused a seller's withdrawal",
  "seller-correction-added": "Corrected a seller's balance",
  "seller-agreement-reminder": "Asked sellers to accept the agreement",
  "delivery-rate-saved": "Changed a delivery rate",
  "delivery-settings-saved": "Changed the delivery fee",
  "selling-unit-saved": "Changed a selling unit",
  "subcategory-saved": "Changed a subcategory",
  "product-type-saved": "Changed a product type",
  "preorder-arrival": "Recorded pre-ordered goods",
  "preorder-date-changed": "Changed a pre-order's expected date",
  "broadcast-sent": "Sent a broadcast notification",
  "brand-enquiry-updated": "Updated a brand's request",
  "brand-saved": "Added or changed a brand",
  "brand-status-changed": "Suspended or reopened a brand",
  "brand-campaign-saved": "Added or changed a brand's advert",
  "brand-campaign-status": "Moved a brand's advert on",
  "brand-payment-confirmed": "Confirmed a brand's payment",
  "brand-payment-undone": "Undid a brand's payment",
  "brand-prices-saved": "Changed the prices of brand adverts",
  "advert-deleted": "Deleted from the adverts",
  "advert-restored": "Brought back a deleted advert",
  "boost-settings-saved": "Changed the boost packages",
  "boost-flyer-saved": "Changed the sellers' boost flyer",
  "boost-stopped": "Stopped a paid boost",
};
const DOCUMENT: Record<string, string> = {
  "ghana-card": "Ghana Card", "business-certificate": "Business certificate", "id-front": "ID (front)", "id-back": "ID (back)", other: "Other document",
};

/** What happened, in a few words. */
export function auditTitle(entry: AuditEntry) {
  if (entry.action === "status-changed") {
    if (entry.operationalStatus === "paused" && entry.status === "approved") return "Paused a seller";
    return SELLER_STATUS[entry.status ?? ""] ?? "Changed a seller's status";
  }
  return TITLES[entry.action] ?? "Administrative action";
}

/** The outcome or reason, when there is one. */
export function auditDetail(entry: AuditEntry) {
  const parts: string[] = [];
  if (entry.action === "product-moderated" && entry.moderationStatus) parts.push(`Outcome: ${entry.moderationStatus}`);
  if (entry.action === "trust-changed" && entry.trusted !== undefined) parts.push(entry.trusted ? "Now trusted" : "No longer trusted");
  if (entry.kind === "operations" && entry.status) parts.push(`Now: ${entry.status}`);
  if (entry.documentKind) parts.push(DOCUMENT[entry.documentKind] ?? entry.documentKind);
  if (entry.reason) parts.push(entry.reason);
  return parts.join(" · ");
}

/** What an operation outside the seller area was about, when no order or product link names it (Phase 17). */
export function operationSubject(entry: AuditEntry) {
  const subject = entry.subject;
  if (!subject || subject.kind === "order" || (subject.kind === "product" && entry.product)) return null;
  if (subject.kind === "customer") return "A customer account";
  return subject.label || null;
}

/** What an entry concerns, in a few words, for the dashboard's one-line rows. */
export function auditAbout(entry: AuditEntry) {
  return entry.product?.name ?? (entry.order && `Order #${entry.order.number}`) ?? entry.application?.businessName ?? entry.administrator?.fullName
    ?? operationSubject(entry) ?? entry.seller?.name ?? AUDIT_KIND_LABEL[entry.kind];
}
