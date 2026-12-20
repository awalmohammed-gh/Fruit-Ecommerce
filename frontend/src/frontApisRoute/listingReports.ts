/**
 * Shopper reports about seller listings (Phase 10, step 3): the reasons a shopper can pick, their labels, and the
 * calls for the storefront (report) and the admin Vendors Products page (list a listing's reports, dismiss them).
 * Module: marketplace moderation. Uses the cookie-aware apiRequest (./client.ts).
 * Interactions: POST /api/products/:id/reports (signed-in customers), GET and POST
 * /api/admin/marketplace/products/:id/reports[/dismiss] (backend/controllers/listingReportController.ts).
 * Security: the server decides who may report (signed-in customers, listings the store shows, never GreenFarm's own
 * products), allows one open report per shopper per listing and rate-limits reports. Admin calls need catalog:read to
 * look and catalog:write to dismiss. Responses never include who reported a listing.
 */
import { apiRequest } from "./client";

export type ReportReason = "wrong-information" | "wrong-photo" | "misleading-price" | "unsafe-food" | "prohibited-item" | "counterfeit" | "offensive" | "pre-order" | "other";

/** What the shopper sees, in the order shown. "other" needs a note. */
export const reportReasons: { value: ReportReason; label: string }[] = [
  { value: "wrong-information", label: "Wrong or misleading description" },
  { value: "wrong-photo", label: "Photo doesn't match the product" },
  { value: "misleading-price", label: "Misleading price" },
  { value: "unsafe-food", label: "Unsafe, spoiled or expired food" },
  { value: "prohibited-item", label: "Prohibited or illegal item" },
  { value: "counterfeit", label: "Fake or counterfeit" },
  { value: "offensive", label: "Offensive content" },
  { value: "pre-order", label: "Problem with a pre-order" },
  { value: "other", label: "Something else" },
];

export const reportReasonLabel = (reason: string) => reportReasons.find(item => item.value === reason)?.label ?? reason;

/** One report as the admin sees it: no reporter, ever. */
export interface ListingReport {
  _id: string;
  reason: ReportReason;
  note: string;
  status: "open" | "dismissed" | "actioned";
  resolution?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  createdAt: string;
}

export const listingReportsApi = {
  /** A signed-in shopper reports a listing (ID or slug). 409 when they already have an open report on it. */
  report: (productId: string, reason: ReportReason, note: string) =>
    apiRequest<{ message: string }>(`/products/${encodeURIComponent(productId)}/reports`, {
      method: "POST", body: JSON.stringify({ reason, note }),
    }),
  /** The reports on one seller listing, newest first. Needs catalog:read or catalog:write. */
  forListing: (productId: string) =>
    apiRequest<{ reports: ListingReport[] }>(`/admin/marketplace/products/${encodeURIComponent(productId)}/reports`),
  /** Closes the listing's open reports as dismissed; the listing is unchanged. Needs catalog:write. */
  dismiss: (productId: string, note: string) =>
    apiRequest<{ dismissed: number }>(`/admin/marketplace/products/${encodeURIComponent(productId)}/reports/dismiss`, {
      method: "POST", body: JSON.stringify({ note }),
    }),
};
