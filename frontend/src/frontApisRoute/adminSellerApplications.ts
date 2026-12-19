/**
 * Admin API client for seller applications (seller onboarding redesign). Feature: seller onboarding, admin review.
 * Used by pages/admin/AdminSellerApplications.tsx (the list) and AdminSellerApplicationDetail.tsx (one application).
 * Endpoints (backend controllers/adminSellerApplicationController.ts, routes/adminRoutes.ts):
 *   GET  /api/admin/seller-applications?status=&q=&sort=newest|oldest|name&page=   list with counts (no drafts)
 *   GET  /api/admin/seller-applications/:id                                         the whole application
 *   GET  /api/admin/seller-applications/:id/documents/:kind                         a five-minute private link
 *   POST /api/admin/seller-applications/:id/start-review | request-changes | reject | reopen | approve
 * Reading needs vendors:read; the actions and document links need vendors:manage and are recorded in the
 * application's history on the server. The server masks ID numbers for operators who can only read.
 */
import { apiRequest } from "./client";
import type { ApplicationStatusValue } from "./sellerApplication";
import type { Section } from "../utils/sellerApplicationForm";
import type { DocumentCheck } from "./vendors";

export type AdminApplicationAction = "start-review" | "request-changes" | "reject" | "reopen" | "approve";
export interface AdminApplicationRow {
  _id: string; reference: string; status: ApplicationStatusValue; businessName: string; businessType: string;
  applicantName: string; applicantEmail: string; location: string; primaryCategory: string; submittedAt: string; updatedAt: string;
}
export type AdminApplicationCounts = Record<Exclude<ApplicationStatusValue, "draft"> | "total", number>;
export interface AdminApplicationEvent {
  action: string; from?: string; to?: string; actor: "applicant" | "admin"; actorEmail?: string; reason?: string;
  sections?: Section[]; documentKind?: string; at: string;
}
export interface AdminSellerApplication {
  _id: string; reference: string; status: ApplicationStatusValue; actions: AdminApplicationAction[];
  submittedAt: string; firstSubmittedAt: string; reviewStartedAt: string | null; approvedAt: string | null; updatedAt: string;
  vendorId: string | null; replacesEarlierApplication: boolean;
  sections: Record<Section, { label: string; complete: boolean; problem: string | null }>;
  applicant: {
    userId: string; fullName: string; accountName: string; email: string; phone: string; emailVerified: boolean; accountActive: boolean;
    accountCreatedAt: string | null;
  };
  business: {
    name?: string; slug?: string; type?: string; description?: string; registrationStatus?: string; registrationNumber?: string; tin?: string;
    memberCount: number | null; logo: string | null; cover: string | null;
  };
  location: Partial<Record<"country" | "region" | "city" | "address" | "digitalAddress" | "operationType" | "pickupNotes" | "businessPhone"
    | "whatsapp" | "businessEmail" | "alternativePhone", string>>;
  categories: { primary: { slug: string; name: string } | null; additional: { slug: string; name: string }[] };
  verification: {
    legalName?: string; idType?: string; idNumber?: string;
    documents: { kind: string; format: string; name: string; bytes: number; uploadedAt: string; check?: DocumentCheck }[];
  };
  agreements: { key: string; version: string; acceptedAt: string; title: string; current: boolean }[];
  changeRequest: { sections: Section[]; message: string; requestedAt: string; requestedByEmail?: string } | null;
  decision: { outcome: "approved" | "rejected"; reason?: string; decidedAt: string; decidedByEmail?: string } | null;
  history: AdminApplicationEvent[];
}
export interface AdminApplicationQuery { status?: string; q?: string; sort?: string; page?: number }
type DetailResponse = { application: AdminSellerApplication };

const base = (id: string) => `/admin/seller-applications/${encodeURIComponent(id)}`;
const post = (body?: unknown): RequestInit => ({ method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const adminSellerApplicationsApi = {
  list: (query: AdminApplicationQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "" && value !== "all") params.set(key, String(value));
    const search = params.toString();
    return apiRequest<{ applications: AdminApplicationRow[]; counts: AdminApplicationCounts; total: number; page: number; totalPages: number }>(
      `/admin/seller-applications${search ? `?${search}` : ""}`);
  },
  get: (id: string) => apiRequest<DetailResponse>(base(id)),
  /** A short-lived link to one private document; the server records that it was opened. */
  /** acceptUnscanned: the operator confirmed opening a document that hasn't passed a malware scan (recorded). */
  document: (id: string, kind: string, acceptUnscanned = false) =>
    apiRequest<{ url: string; expiresAt: string; scan: DocumentCheck }>(`${base(id)}/documents/${encodeURIComponent(kind)}${acceptUnscanned ? "?unscanned=accept" : ""}`),
  startReview: (id: string) => apiRequest<DetailResponse>(`${base(id)}/start-review`, post()),
  requestChanges: (id: string, sections: Section[], message: string) => apiRequest<DetailResponse>(`${base(id)}/request-changes`, post({ sections, message })),
  reject: (id: string, reason: string) => apiRequest<DetailResponse>(`${base(id)}/reject`, post({ reason })),
  reopen: (id: string) => apiRequest<DetailResponse>(`${base(id)}/reopen`, post()),
  approve: (id: string) =>
    apiRequest<DetailResponse & { vendor: { _id: string; slug: string; name: string }; alreadyApproved: boolean }>(`${base(id)}/approve`, post()),
};
