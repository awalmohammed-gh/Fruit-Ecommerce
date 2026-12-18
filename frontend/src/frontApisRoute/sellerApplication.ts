/**
 * Seller application API client (Seller Center Phase B). Feature: seller onboarding.
 * Used by pages/sellerCenter/SellerApply.tsx for the guided application:
 *   - the saved draft (GET/PUT/DELETE /api/vendors/application/draft), so an applicant can leave and come back
 *   - the shop address check (GET /api/vendors/application/slug)
 *   - the logo upload (POST /api/vendors/application/logo) and the optional verification documents
 *     (POST/DELETE /api/vendors/application/documents)
 *   - submitting (POST /api/vendors/apply), which for a rejected application resubmits it (Seller Center Phase C)
 *   - where the application stands, with its history (GET /api/vendors/application/status, Phase D)
 * Every call uses the cookie-aware client (./client.ts). The server finds the draft by the signed-in account and
 * checks everything again; documents are stored privately and the API never returns a link to them.
 */
import { apiRequest } from "./client";
import type { SellerStatus } from "./vendors";
import type { ApplicationData, DocumentKind } from "../utils/sellerApplicationForm";

/** A verification document on the draft: what it is and its file details, never where it is stored. */
export interface ApplicationDocument {
  kind: DocumentKind;
  format: "jpg" | "png" | "pdf";
  name: string;
  bytes: number;
  uploadedAt: string;
}
export interface ApplicationDraft {
  /** The step the applicant was on (1 account … 5 review). */
  step: number;
  data: ApplicationData;
  documents: ApplicationDocument[];
  expiresAt: string;
  updatedAt?: string;
}
/**
 * The business this account already applied with, if any. reviewReason is GreenFarm's note (owner only);
 * canResubmit is true for the owner of a rejected application, who may update it and send it back (Phase C).
 */
export interface ExistingApplication { slug: string; name: string; status: SellerStatus; reviewReason?: string; canResubmit?: boolean }

/** One step in an application's history, from the business's activity log. */
export interface ApplicationEvent {
  event: "submitted" | "resubmitted" | "reopened" | "approved" | "rejected" | "suspended" | "reinstated";
  at: string;
}
/** The status page's data: the application (with its history for the owner), or an unfinished draft. */
export interface ApplicationStatus {
  application: (ExistingApplication & { operationalStatus: "active" | "paused"; submittedAt?: string; history: ApplicationEvent[] }) | null;
  draft: { step: number; updatedAt?: string; expiresAt: string } | null;
}

export const sellerApplicationApi = {
  status: () => apiRequest<ApplicationStatus>("/vendors/application/status"),
  draft: () => apiRequest<{ draft: ApplicationDraft | null; application: ExistingApplication | null }>("/vendors/application/draft"),
  saveDraft: (step: number, data: ApplicationData) =>
    apiRequest<{ draft: ApplicationDraft }>("/vendors/application/draft", { method: "PUT", body: JSON.stringify({ step, ...data }) }),
  discardDraft: () => apiRequest<{ message: string }>("/vendors/application/draft", { method: "DELETE" }),
  /** available false comes with a message saying why (taken, or not a usable address). */
  checkSlug: (slug: string) =>
    apiRequest<{ slug: string; available: boolean; message?: string }>(`/vendors/application/slug?slug=${encodeURIComponent(slug)}`),
  uploadLogo: (file: File) => {
    const body = new FormData();
    body.append("image", file);
    return apiRequest<{ url: string }>("/vendors/application/logo", { method: "POST", body });
  },
  uploadDocument: (kind: DocumentKind, file: File) => {
    const body = new FormData();
    body.append("document", file);
    return apiRequest<{ document: ApplicationDocument }>(`/vendors/application/documents?kind=${kind}`, { method: "POST", body });
  },
  removeDocument: (kind: DocumentKind) =>
    apiRequest<{ message: string }>(`/vendors/application/documents/${kind}`, { method: "DELETE" }),
  submit: (data: ApplicationData) =>
    apiRequest<{ vendor: ExistingApplication }>("/vendors/apply", { method: "POST", body: JSON.stringify({ ...data, acceptTerms: true }) }),
};
