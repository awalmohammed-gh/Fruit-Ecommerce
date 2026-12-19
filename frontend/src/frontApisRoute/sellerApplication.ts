/**
 * Seller application API client (seller onboarding redesign). Feature: seller onboarding.
 * Used by pages/sellerCenter/SellerApply.tsx (the onboarding steps), SellerStatus.tsx (application status) and the
 * Seller Center pages that show where an application stands. Endpoints (backend controllers/sellerApplicationController.ts):
 *   GET    /api/vendors/application                    the application (or an older one) and what each section needs
 *   PUT    /api/vendors/application/sections/:section  saves a step; complete: true runs every rule (Continue)
 *   POST   /api/vendors/application/email-code         emails a code to confirm the account's email
 *   POST   /api/vendors/application/verify-email       confirms it
 *   POST   /api/vendors/application/logo | cover       pictures (with upload progress); DELETE removes them
 *   POST   /api/vendors/application/documents?kind=    private verification documents (with progress); DELETE …/:kind
 *   GET    /api/vendors/application/slug               shop address check
 *   POST   /api/vendors/application/submit             sends the application for review
 *   DELETE /api/vendors/application                    discards a draft
 *   GET    /api/vendors/application/agreements         the agreements and their versions
 * Every response that changes the application returns the whole applicant view, so the page always shows what the
 * server stored. The server finds the application by the signed-in account and checks everything again; documents
 * are stored privately and the API never returns a link to them.
 */
import { apiRequest, uploadRequest } from "./client";
import type { DocumentKind, Section } from "../utils/sellerApplicationForm";

export type ApplicationStatusValue = "draft" | "pending" | "under_review" | "changes_requested" | "approved" | "rejected";
/** check: the server's malware scan; "pending" until a scan has passed the document (it stays private meanwhile). */
export interface ApplicationDocument { kind: DocumentKind | "ghana-card"; format: "jpg" | "png" | "pdf"; name: string; bytes: number; uploadedAt: string; check?: "approved" | "pending" | "rejected" }
export interface SellerAgreement { key: string; title: string; version: string; summary: string; points: string[] }
export interface ApplicationEvent { action: string; at: string; sections?: Section[]; reason?: string }

/** The application as its applicant sees it. */
export interface SellerApplication {
  id: string;
  reference: string | null;
  status: ApplicationStatusValue;
  step: number;
  /** The first step that still needs attention (7 = everything is complete). */
  nextStep: number;
  editableSections: Section[];
  sections: Record<Section, { complete: boolean; problem: string | null }>;
  account: { fullName: string; email: string; phone: string; emailVerified: boolean; emailVerificationRequired: boolean };
  business: {
    name: string; slug: string; type: string; description: string; registrationStatus: string; registrationNumber: string; tin: string;
    memberCount: number | null; logo: string | null; cover: string | null; slugLocked: boolean;
  };
  location: {
    country: string; region: string; city: string; address: string; digitalAddress: string; operationType: string; pickupNotes: string;
    businessPhone: string; whatsapp: string; businessEmail: string; alternativePhone: string;
  };
  categories: { primary: string; additional: string[]; names: Record<string, string> };
  verification: { legalName: string; idType: string; idNumber: string; documents: ApplicationDocument[] };
  agreements: { accepted: string[]; records: { key: string; version: string; acceptedAt: string }[] };
  changeRequest: { sections: Section[]; message: string; requestedAt: string } | null;
  decision: { outcome: "approved" | "rejected"; reason: string; decidedAt: string } | null;
  submittedAt: string | null;
  firstSubmittedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  vendor: { slug: string; name: string } | null;
  history: ApplicationEvent[];
}
/** An application made before the redesign, which lives on its vendor record. */
export interface LegacyApplication { slug: string; name: string; status: "pending" | "approved" | "rejected" | "suspended"; submittedAt?: string; reviewReason?: string }
export interface ApplicationResponse { application: SellerApplication | null; legacy: LegacyApplication | null; canStart: boolean }
type ViewResponse = { application: SellerApplication; message?: string };

export const sellerApplicationApi = {
  get: () => apiRequest<ApplicationResponse>("/vendors/application"),
  agreements: () => apiRequest<{ agreements: SellerAgreement[] }>("/vendors/application/agreements"),
  /** complete: true checks every rule (Continue); false saves what is there (Save and exit, Previous). */
  save: (section: Section, data: unknown, complete: boolean, step?: number) =>
    apiRequest<ViewResponse>(`/vendors/application/sections/${section}`, { method: "PUT", body: JSON.stringify({ data, complete, ...(step ? { step } : {}) }) }),
  sendEmailCode: () => apiRequest<{ message: string; resendIn?: number; verified?: boolean }>("/vendors/application/email-code", { method: "POST" }),
  verifyEmail: (code: string) => apiRequest<ViewResponse>("/vendors/application/verify-email", { method: "POST", body: JSON.stringify({ code }) }),
  uploadImage: (field: "logo" | "cover", file: File, onProgress?: (percent: number) => void) => {
    const body = new FormData();
    body.append("image", file);
    return uploadRequest<ViewResponse>(`/vendors/application/${field}`, body, onProgress);
  },
  removeImage: (field: "logo" | "cover") => apiRequest<ViewResponse>(`/vendors/application/${field}`, { method: "DELETE" }),
  uploadDocument: (kind: DocumentKind, file: File, onProgress?: (percent: number) => void) => {
    const body = new FormData();
    body.append("document", file);
    return uploadRequest<ViewResponse>(`/vendors/application/documents?kind=${kind}`, body, onProgress);
  },
  removeDocument: (kind: DocumentKind) => apiRequest<ViewResponse>(`/vendors/application/documents/${kind}`, { method: "DELETE" }),
  /** available false comes with a message saying why (taken, or not a usable address). */
  checkSlug: (slug: string) =>
    apiRequest<{ slug: string; available: boolean; message?: string; suggestion?: string }>(`/vendors/application/slug?slug=${encodeURIComponent(slug)}`),
  submit: () => apiRequest<ViewResponse>("/vendors/application/submit", { method: "POST" }),
  discard: () => apiRequest<{ message: string }>("/vendors/application", { method: "DELETE" }),
};
