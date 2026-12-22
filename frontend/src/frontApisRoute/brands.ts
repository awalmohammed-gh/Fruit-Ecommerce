/**
 * Brand advertising (2026-12-22): outside businesses that pay to show a picture advert. Module: marketing API.
 * - Anyone: brandsApi.options (prices and full times) and brandsApi.enquire (the answers, with a picture or GIF if there
 *   is one), for the form at /promote-your-brand.
 * - Marketing: requests, brands and campaigns (/api/admin/marketplace/brand-…); approving and sending back are the
 *   Super Admin's alone, like saving the prices, and the server refuses everyone else.
 * - Finance: /api/admin/finance/brand-payments, to confirm money that has arrived.
 * - The store: brandsApi.pictures, the adverts that run now (hooks/useBrandPicture.ts). Views and clicks are sent by
 *   utils/brandCounts.ts; marketing reads the totals with brandsApi.results.
 * Shoppers can't read anything else here. Names here avoid "ad" on its own: ad blockers block addresses that contain it.
 */
import { apiRequest, uploadRequest } from "./client";
import type { FullTime } from "../utils/brandTimes";
import type { Tone } from "../components/admin/Badge";

export type BrandPlace = "home-banner" | "home-row" | "category";
export const BRAND_PLACES: { value: BrandPlace; label: string; hint: string }[] = [
  { value: "home-banner", label: "Home page banner", hint: "In the big banner at the top of the home page." },
  { value: "home-row", label: "Between home page rows", hint: "A wide picture between two rows of products." },
  { value: "category", label: "Category pages", hint: "A wide picture where people choose what to buy." },
];
export const placeName = (place: BrandPlace) => BRAND_PLACES.find((entry) => entry.value === place)?.label ?? place;
/** The two pictures every advert needs, in the shape the store will show them. */
export const WIDE_PICTURE = { width: 1820, height: 520 }, PHONE_PICTURE = { width: 1080, height: 675 };

export interface Enquiry {
  _id: string; company: string; contactName: string; email: string; phone: string; website: string;
  /** What it chose. Missing in requests from before 2026-12-22, which have `places` and `when` in their own words. */
  place?: BrandPlace | "unsure"; startsAt?: string; endsAt?: string; days?: number; price?: number; picture?: string;
  places: BrandPlace[]; when: string; budget: string; message: string;
  status: "new" | "contacted" | "closed"; handledBy: string; createdAt: string;
}
/** `price` is the total the business saw, or null when there was none: the server refuses the request if it has changed. */
export type EnquiryInput = Pick<Enquiry, "company" | "contactName" | "email" | "phone" | "website" | "budget" | "message"> & { place: string; start: string; days: number; price: number | null; fax: string };
export interface BrandOptions { places: { place: BrandPlace; dayPrice: number | null; full: FullTime[] }[]; leadDays: number; aheadDays: number; maxDays: number }
export interface BrandSettings { prices: Record<BrandPlace, number>; room: Record<BrandPlace, number>; updatedBy: string; updatedAt: string | null }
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
/** How often an advert was seen and clicked. */
export interface AdvertTotals { views: number; clicks: number }
export interface AdvertResults { total: AdvertTotals; days: ({ day: string } & AdvertTotals)[]; places: ({ place: BrandPlace } & AdvertTotals)[] }
export interface Campaign extends PayableCampaign, AdvertTotals {
  places: BrandPlace[]; category: string; wideImage: string; phoneImage: string; alt: string; link: string;
  status: "draft" | "submitted" | "approved" | "paused" | "cancelled"; history: CampaignEvent[]; approvedBy: string; createdBy: string; createdAt: string;
}
export interface CampaignInput {
  brand: string; name: string; places: BrandPlace[]; category: string; start: string; days: number;
  wideImage: string; phoneImage: string; alt: string; link: string; price: number;
}
export type CampaignStep = "submit" | "approve" | "reopen" | "pause" | "resume";
export interface PaymentInput { method: PaymentMethod; reference: string; amount: number; receivedOn: string }

const send = (method: "POST" | "PUT" | "PATCH", body: object = {}) => ({ method, body: JSON.stringify(body) });
const market = "/admin/marketplace", campaigns = `${market}/brand-campaigns`, payments = "/admin/finance/brand-payments";
type Saved = { message: string };

/** A running advert, as shoppers get it. */
export interface BrandPicture { id: string; brand: string; places: BrandPlace[]; category: string; wideImage: string; phoneImage: string; alt: string; link: string }
/** One advert in one place for one page view: a new object each time, so it is counted once (utils/brandCounts.ts). */
export interface ShownPicture extends BrandPicture { place: BrandPlace }

export const brandsApi = {
  pictures: () => apiRequest<{ pictures: BrandPicture[] }>("/content/brand-pictures"),
  options: () => apiRequest<BrandOptions>("/content/brand-options"),
  enquire: (input: EnquiryInput, picture: File | null, onProgress?: (percent: number) => void) => {
    const body = new FormData();
    body.append("details", JSON.stringify(input));
    if (picture) body.append("picture", picture);
    return uploadRequest<Saved>("/content/brand-enquiries", body, onProgress);
  },
  settings: () => apiRequest<{ settings: BrandSettings }>(`${market}/brand-settings`),
  saveSettings: (input: Pick<BrandSettings, "prices" | "room">) => apiRequest<Saved>(`${market}/brand-settings`, send("PUT", input)),

  enquiries: () => apiRequest<{ enquiries: Enquiry[] }>(`${market}/brand-enquiries`),
  setEnquiry: (id: string, status: Enquiry["status"]) => apiRequest<Saved>(`${market}/brand-enquiries/${id}`, send("PATCH", { status })),
  brands: () => apiRequest<{ brands: Brand[] }>(`${market}/brands`),
  saveBrand: (id: string | null, input: BrandInput) => apiRequest<Saved & { brand: Brand }>(id ? `${market}/brands/${id}` : `${market}/brands`, send(id ? "PUT" : "POST", input)),
  setBrandStatus: (id: string, status: Brand["status"]) => apiRequest<Saved>(`${market}/brands/${id}/status`, send("PATCH", { status })),
  campaigns: () => apiRequest<{ campaigns: Campaign[] }>(campaigns),
  results: (id: string) => apiRequest<AdvertResults>(`${campaigns}/${id}/results`),
  saveCampaign: (id: string | null, input: CampaignInput) => apiRequest<Saved>(id ? `${campaigns}/${id}` : campaigns, send(id ? "PUT" : "POST", input)),
  step: (id: string, step: CampaignStep) => apiRequest<Saved>(`${campaigns}/${id}/${step}`, send("POST")),
  sendBack: (id: string, reason: string) => apiRequest<Saved>(`${campaigns}/${id}/send-back`, send("POST", { reason })),
  move: (id: string, start: string) => apiRequest<Saved>(`${campaigns}/${id}/move`, send("POST", { start })),
  cancel: (id: string, reason: string) => apiRequest<Saved>(`${campaigns}/${id}/cancel`, send("POST", { reason })),

  payments: () => apiRequest<{ campaigns: PayableCampaign[] }>(payments),
  confirmPayment: (id: string, input: PaymentInput) => apiRequest<Saved>(`${payments}/${id}/confirm`, send("POST", input)),
  undoPayment: (id: string, reason: string) => apiRequest<Saved>(`${payments}/${id}/undo`, send("POST", { reason })),
};
