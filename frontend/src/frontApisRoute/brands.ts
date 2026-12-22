/**
 * Brand advertising (2026-12-22): outside businesses that pay to show a picture advert. Module: marketing API.
 * - Anyone: brandsApi.enquire (POST /api/content/brand-enquiries), the form at /promote-your-brand.
 * - Marketing: requests, brands and campaigns (/api/admin/marketplace/brand-…); approving and sending back are the
 *   Super Admin's alone, and the server refuses everyone else.
 * - Finance: /api/admin/finance/brand-payments, to confirm money that has arrived.
 * Shoppers can't read any of this. Names here avoid "ad" on its own: ad blockers block addresses that contain it.
 */
import { apiRequest } from "./client";
import type { Tone } from "../components/admin/Badge";

export type BrandPlace = "home-banner" | "home-row" | "category";
export const BRAND_PLACES: { value: BrandPlace; label: string; hint: string }[] = [
  { value: "home-banner", label: "Home page banner", hint: "One slide in the big banner at the top of the home page, never the first one." },
  { value: "home-row", label: "Between home page rows", hint: "One wide picture between two rows of products on the home page." },
  { value: "category", label: "Category pages", hint: "One wide picture on category pages: every category, or only one." },
];
export const placeName = (place: BrandPlace) => BRAND_PLACES.find((entry) => entry.value === place)?.label ?? place;
/** The two pictures every advert needs, in the shape the store will show them. */
export const WIDE_PICTURE = { width: 1820, height: 520 }, PHONE_PICTURE = { width: 1080, height: 675 };

export interface Enquiry {
  _id: string; company: string; contactName: string; email: string; phone: string; website: string;
  places: BrandPlace[]; when: string; budget: string; message: string;
  status: "new" | "contacted" | "closed"; handledBy: string; createdAt: string;
}
export type EnquiryInput = Pick<Enquiry, "company" | "contactName" | "email" | "phone" | "website" | "places" | "when" | "budget" | "message"> & { fax: string };
export interface Brand {
  _id: string; name: string; contactName: string; email: string; phone: string; website: string; business: string; notes: string;
  status: "active" | "suspended"; createdAt: string;
}
export type BrandInput = Pick<Brand, "name" | "contactName" | "email" | "phone" | "website" | "business" | "notes">;

export type CampaignState = "draft" | "submitted" | "awaiting-payment" | "scheduled" | "running" | "paused" | "brand-suspended" | "ended" | "cancelled";
/** What each state is called on the page. */
export const CAMPAIGN_STATE: Record<CampaignState, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" }, submitted: { label: "Waiting for approval", tone: "warning" },
  "awaiting-payment": { label: "Waiting for payment", tone: "warning" }, scheduled: { label: "Scheduled", tone: "info" },
  running: { label: "Running", tone: "success" }, paused: { label: "Paused", tone: "neutral" },
  "brand-suspended": { label: "Brand suspended", tone: "danger" }, ended: { label: "Ended", tone: "neutral" }, cancelled: { label: "Cancelled", tone: "danger" },
};
export type PaymentMethod = "bank" | "mobile-money" | "cheque" | "cash";
export const PAYMENT_METHODS: { value: PaymentMethod; label: string; hint: string }[] = [
  { value: "bank", label: "Bank transfer", hint: "Use the bank's own transfer number." },
  { value: "mobile-money", label: "Mobile money", hint: "Use the transaction ID from the network's message." },
  { value: "cheque", label: "Cheque", hint: "Only after the bank has cleared it. Use the cheque number." },
  { value: "cash", label: "Cash", hint: "Use the number of the receipt you gave." },
];
export const methodName = (method: PaymentMethod) => PAYMENT_METHODS.find((entry) => entry.value === method)?.label ?? method;
export interface CampaignPayment { method: PaymentMethod; reference: string; amount: number; receivedOn: string; confirmedBy: string; confirmedAt: string }
/** What Finance gets: no pictures, history or contact details. */
export interface PayableCampaign {
  _id: string; brand: { _id: string | null; name: string }; name: string; price: number; startsAt: string; endsAt: string; state: CampaignState; payment?: CampaignPayment;
}
export interface CampaignEvent { action: string; actor: string; at: string; note?: string }
export interface Campaign extends PayableCampaign {
  places: BrandPlace[]; category: string; wideImage: string; phoneImage: string; alt: string; link: string;
  status: "draft" | "submitted" | "approved" | "paused" | "cancelled"; history: CampaignEvent[]; approvedBy: string; createdBy: string; createdAt: string;
}
export interface CampaignInput {
  brand: string; name: string; places: BrandPlace[]; category: string; startDay: string; endDay: string;
  wideImage: string; phoneImage: string; alt: string; link: string; price: number;
}
export type CampaignStep = "submit" | "approve" | "reopen" | "pause" | "resume";
export interface PaymentInput { method: PaymentMethod; reference: string; amount: number; receivedOn: string }

const send = (method: "POST" | "PUT" | "PATCH", body: object = {}) => ({ method, body: JSON.stringify(body) });
const market = "/admin/marketplace", campaigns = `${market}/brand-campaigns`, payments = "/admin/finance/brand-payments";
type Saved = { message: string };

export const brandsApi = {
  enquire: (input: EnquiryInput) => apiRequest<Saved>("/content/brand-enquiries", send("POST", input)),

  enquiries: () => apiRequest<{ enquiries: Enquiry[] }>(`${market}/brand-enquiries`),
  setEnquiry: (id: string, status: Enquiry["status"]) => apiRequest<Saved>(`${market}/brand-enquiries/${id}`, send("PATCH", { status })),
  brands: () => apiRequest<{ brands: Brand[] }>(`${market}/brands`),
  saveBrand: (id: string | null, input: BrandInput) => apiRequest<Saved & { brand: Brand }>(id ? `${market}/brands/${id}` : `${market}/brands`, send(id ? "PUT" : "POST", input)),
  setBrandStatus: (id: string, status: Brand["status"]) => apiRequest<Saved>(`${market}/brands/${id}/status`, send("PATCH", { status })),
  campaigns: () => apiRequest<{ campaigns: Campaign[] }>(campaigns),
  saveCampaign: (id: string | null, input: CampaignInput) => apiRequest<Saved & { campaign: Campaign }>(id ? `${campaigns}/${id}` : campaigns, send(id ? "PUT" : "POST", input)),
  step: (id: string, step: CampaignStep) => apiRequest<Saved>(`${campaigns}/${id}/${step}`, send("POST")),
  sendBack: (id: string, reason: string) => apiRequest<Saved>(`${campaigns}/${id}/send-back`, send("POST", { reason })),
  cancel: (id: string, reason: string) => apiRequest<Saved>(`${campaigns}/${id}/cancel`, send("POST", { reason })),

  payments: () => apiRequest<{ campaigns: PayableCampaign[] }>(payments),
  confirmPayment: (id: string, input: PaymentInput) => apiRequest<Saved>(`${payments}/${id}/confirm`, send("POST", input)),
  undoPayment: (id: string, reason: string) => apiRequest<Saved>(`${payments}/${id}/undo`, send("POST", { reason })),
};
