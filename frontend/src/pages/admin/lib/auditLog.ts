/**
 * Wording for the platform audit log (Phase 14): turns an audit entry (frontApisRoute/platformAdmin.ts) into a title
 * ("Suspended a seller", "Opened a seller's orders"…) and a detail line (the reason, the document or the new
 * permission state). Pure, no React. Used by AdminAuditLog.tsx and the dashboard's Recent activity panel.
 */
import type { AuditEntry, AuditKind } from "../../../frontApisRoute/platformAdmin";

export const AUDIT_KIND_LABEL: Record<AuditKind, string> = {
  sellers: "Seller", listings: "Listing", access: "Access", applications: "Application", administrators: "Admin",
};

const SELLER_STATUS: Record<string, string> = {
  approved: "Approved a seller", rejected: "Rejected a seller", suspended: "Suspended a seller", pending: "Reopened a seller's application",
};
const TITLES: Record<string, string> = {
  created: "Added a seller",
  "trust-changed": "Changed trusted-seller status",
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
  "platform-order-inspected": "Opened a seller's order",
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
  if (entry.documentKind) parts.push(DOCUMENT[entry.documentKind] ?? entry.documentKind);
  if (entry.reason) parts.push(entry.reason);
  return parts.join(" · ");
}
