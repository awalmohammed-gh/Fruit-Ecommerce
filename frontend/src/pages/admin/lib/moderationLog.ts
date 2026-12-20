/**
 * Moderation log wording (Phase 10 step 6): turns a decision from GET /api/admin/marketplace/moderation-log into a
 * short title and an optional detail line for the admin Moderation Log page. Module: pages/admin/lib. Pure, no React
 * or network; type-only imports. Tested by tests/moderation-log.test.ts.
 */
import type { ModerationEntry, ModerationKind } from "../../../frontApisRoute/moderationLog";

export const KIND_LABEL: Record<ModerationKind, string> = { seller: "Seller", listing: "Listing", report: "Reports", promotion: "Promotion" };

const STATUS: Record<string, string> = {
  approved: "Seller approved",
  rejected: "Application rejected",
  suspended: "Seller suspended",
  pending: "Application reopened for review",
};
const LISTING: Record<string, string> = {
  approved: "Listing approved",
  rejected: "Listing rejected",
  removed: "Listing taken down",
  pending: "Listing sent back for review",
};
const CAMPAIGN: Record<string, string> = {
  "campaign-created": "Campaign created",
  "campaign-edited": "Campaign edited",
  "campaign-published": "Campaign published",
  "campaign-ended": "Campaign ended",
};

/** What happened, in a few words. */
export function entryTitle(entry: ModerationEntry) {
  switch (entry.action) {
    case "status-changed": return STATUS[entry.status ?? ""] ?? "Seller status changed";
    case "trust-changed": return entry.trusted ? "Seller trusted: listings go live without review" : "Trust removed: listings are reviewed again";
    case "preorders-suspended": return "Seller's new pre-orders stopped";
    case "preorders-allowed": return "Seller may take pre-orders again";
    case "product-moderated": return LISTING[entry.moderationStatus ?? ""] ?? "Listing reviewed";
    case "reports-dismissed": return `Dismissed ${entry.count ?? 1} shopper report${entry.count === 1 ? "" : "s"}`;
    case "promotion-included": return "Listing added to a promotion";
    case "promotion-removed": return "Listing taken out of a promotion";
    default: return CAMPAIGN[entry.action] ?? "Decision recorded";
  }
}

/**
 * The detail line: the stated reason ("Reason: …"), or for promotions the campaign and its dates or what an edit
 * changed (shown as written). Empty when there is nothing to add.
 */
export function entryDetail(entry: ModerationEntry) {
  if (!entry.reason) return "";
  return entry.kind === "promotion" ? entry.reason : `Reason: ${entry.reason}`;
}
