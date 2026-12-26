/**
 * Brand advertising (2026-12-22): outside businesses that pay to show a picture advert. Module: marketing API.
 * - Anyone: brandsApi.options (packages and full times) and brandsApi.enquire (the answers with the pictures or GIFs),
 *   for /promote-your-brand and its form (/promote-your-brand/start).
 * - A brand with its private link: payView, startPay and renew (/promote-your-brand/pay). The code from the link is the
 *   only key; it is sent in the body, never in an address.
 *   resultsView: how its advert is doing (/promote-your-brand/results), with a code of its own.
 * - Marketing: requests, brands and campaigns (/api/admin/marketplace/brand-…); approving and sending back are the
 *   Super Admin's alone, like saving the packages, and the server refuses everyone else.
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
  /** The package it chose, or "" when it asked GreenFarm to choose; missing in the first requests, which chose a place. */
  package?: PackageKey | ""; packageName?: string;
  /** GreenFarm makes the picture; what it sent is only to work from. */
  design?: boolean;
  startsAt?: string; endsAt?: string; days?: number; price?: number; picture?: string; phonePicture?: string;
  place?: BrandPlace | "unsure"; places: BrandPlace[]; when: string; budget: string; message: string;
  status: "new" | "contacted" | "approved" | "sent-back" | "closed"; reason?: string; handledBy: string; createdAt: string;
}
export type PackageKey = "starter" | "standard" | "premium" | "full";
/** recommended: the badge on the page with all the plans, on at most one package. */
export interface BrandPackage { key: PackageKey; name: string; places: BrandPlace[]; days: number; price: number; active: boolean; recommended?: boolean }
/** A package on the request page. No price: "We send you the price". `full`: when one of its places has no room. */
export type OfferedPackage = Omit<BrandPackage, "price" | "active"> & { price: number | null; full: FullTime[] };
/** `price` and `days` are what the business saw (null: no price yet): the server refuses the request if they have changed. */
export type EnquiryInput = Pick<Enquiry, "company" | "contactName" | "email" | "phone" | "website" | "message"> & { package: string; design: boolean; start: string; days: number | null; price: number | null; fax: string };
export interface BrandOptions { packages: OfferedPackage[]; designFee: number | null; leadDays: number; aheadDays: number }
export interface BrandSettings { packages: BrandPackage[]; designFee: number; room: Record<BrandPlace, number>; updatedBy: string; updatedAt: string | null }
/** What staff add when they approve a request: only what the brand left open. */
export interface ApproveInput { package?: string; price?: number; start?: string; wideImage?: string; phoneImage?: string; link?: string }
/** The brand's private payment link (null when the site's address isn't set up), and whether it was emailed. */
export interface PayLinkAnswer { message: string; link: string | null; emailed: boolean }
/** A brand's private page. `renew`: what carrying on would cost; `next`: the code of the advert that already carries on. */
export interface PayView {
  brand: string; packageName: string; places: BrandPlace[]; wideImage: string; phoneImage: string; alt: string; startsAt: string; endsAt: string; price: number; payBy: string | null;
  state: CampaignState; paid: boolean; started: boolean; online: boolean; renew: { price: number; days: number; startsAt: string } | null; next: string | null;
}
export interface Brand {
  _id: string; name: string; contactName: string; email: string; phone: string; website: string; business: string; notes: string;
  status: "active" | "suspended"; createdAt: string;
}
export type BrandInput = Pick<Brand, "name" | "contactName" | "email" | "phone" | "website" | "business" | "notes">;

export type CampaignState = "draft" | "submitted" | "awaiting-payment" | "unpaid" | "scheduled" | "running" | "paused" | "brand-suspended" | "ended" | "cancelled";
/** What each state is called on the page. */
export const CAMPAIGN_STATE: Record<CampaignState, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" }, submitted: { label: "Waiting for approval", tone: "warning" },
  "awaiting-payment": { label: "Waiting for payment", tone: "warning" }, unpaid: { label: "Not paid in time", tone: "danger" }, scheduled: { label: "Scheduled", tone: "info" },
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
export const methodName = (method: PaymentMethod | "paystack") => method === "paystack" ? "Paid online, Paystack" : PAYMENT_METHODS.find((entry) => entry.value === method)?.label ?? method;
/** "paystack": paid on the brand's private page and confirmed by Paystack itself. */
export interface CampaignPayment { method: PaymentMethod | "paystack"; reference: string; amount: number; receivedOn: string; confirmedBy: string; confirmedAt: string }
/** What Finance gets: no pictures, history or contact details. */
export interface PayableCampaign {
  _id: string; brand: { _id: string | null; name: string }; name: string; price: number; startsAt: string; endsAt: string; state: CampaignState; payment?: CampaignPayment;
}
export interface CampaignEvent { action: string; actor: string; at: string; note?: string }
/** How often an advert was seen and clicked. */
export interface AdvertTotals { views: number; clicks: number }
export interface AdvertResults { total: AdvertTotals; days: ({ day: string } & AdvertTotals)[]; places: ({ place: BrandPlace } & AdvertTotals)[] }
/** A brand's private results page. `asOf`: the server's time when these numbers were read. */
export interface ResultsView {
  brand: string; packageName: string; places: BrandPlace[]; wideImage: string; phoneImage: string; alt: string; startsAt: string; endsAt: string;
  state: "waiting" | "running" | "paused" | "ended" | "cancelled"; asOf: string; results: AdvertResults;
}
/** For staff: the results link (null when the site's address isn't set up), the brand's address and whether it was emailed. */
export interface ResultsLinkAnswer { message: string; link: string | null; to: string; emailed: boolean }
export interface Campaign extends PayableCampaign, AdvertTotals {
  /** When the brand was emailed its results link by itself: at the start, and after the end. */
  liveMailAt?: string; endMailAt?: string;
  /** What deleting it does; null: it can't be deleted yet (paid and not over). */
  deletion: "erased" | "hidden" | null;
  package?: string; packageName?: string; payBy?: string; contact?: { name: string; email: string };
  places: BrandPlace[]; category: string; wideImage: string; phoneImage: string; alt: string; link: string;
  status: "draft" | "submitted" | "approved" | "paused" | "cancelled"; history: CampaignEvent[]; approvedBy: string; createdBy: string; createdAt: string;
}
/** `newBrand` instead of `brand`: a company that isn't on the Brands tab yet; the server adds both together. */
export interface CampaignInput {
  brand?: string; newBrand?: BrandInput; name: string; places: BrandPlace[]; category: string; start: string; days: number;
  wideImage: string; phoneImage: string; alt: string; link: string; price: number;
}
export type CampaignStep = "submit" | "approve" | "reopen" | "pause" | "resume";
export interface PaymentInput { method: PaymentMethod; reference: string; amount: number; receivedOn: string }

const send = (method: "POST" | "PUT" | "PATCH" | "DELETE", body: object = {}) => ({ method, body: JSON.stringify(body) });
const market = "/admin/marketplace", campaigns = `${market}/brand-campaigns`, payments = "/admin/finance/brand-payments";
type Saved = { message: string };

/** A running advert, as shoppers get it. */
export interface BrandPicture { id: string; brand: string; places: BrandPlace[]; category: string; wideImage: string; phoneImage: string; alt: string; link: string }
/** One advert in one place for one page view: a new object each time, so it is counted once (utils/brandCounts.ts). */
export interface ShownPicture extends BrandPicture { place: BrandPlace }

export const brandsApi = {
  pictures: () => apiRequest<{ pictures: BrandPicture[] }>("/content/brand-pictures"),
  options: () => apiRequest<BrandOptions>("/content/brand-options"),
  enquire: (input: EnquiryInput, picture: File | null, phonePicture: File | null, onProgress?: (percent: number) => void) => {
    const body = new FormData();
    body.append("details", JSON.stringify(input));
    if (picture) body.append("picture", picture);
    if (phonePicture) body.append("phonePicture", phonePicture);
    return uploadRequest<Saved>("/content/brand-enquiries", body, onProgress);
  },
  payView: (code: string) => apiRequest<PayView>("/content/brand-pay", send("POST", { code })),
  startPay: (code: string) => apiRequest<{ url: string }>("/content/brand-pay/start", send("POST", { code })),
  renew: (code: string) => apiRequest<{ code: string }>("/content/brand-pay/renew", send("POST", { code })),
  resultsView: (code: string) => apiRequest<ResultsView>("/content/brand-results", send("POST", { code })),
  settings: () => apiRequest<{ settings: BrandSettings }>(`${market}/brand-settings`),
  saveSettings: (input: Pick<BrandSettings, "packages" | "designFee" | "room">) => apiRequest<Saved>(`${market}/brand-settings`, send("PUT", input)),

  enquiries: () => apiRequest<{ enquiries: Enquiry[] }>(`${market}/brand-enquiries`),
  setEnquiry: (id: string, status: Enquiry["status"]) => apiRequest<Saved>(`${market}/brand-enquiries/${id}`, send("PATCH", { status })),
  approveEnquiry: (id: string, input: ApproveInput) => apiRequest<PayLinkAnswer>(`${market}/brand-enquiries/${id}/approve`, send("POST", input)),
  sendBackEnquiry: (id: string, reason: string) => apiRequest<Saved & { emailed: boolean }>(`${market}/brand-enquiries/${id}/send-back`, send("POST", { reason })),
  brands: () => apiRequest<{ brands: Brand[] }>(`${market}/brands`),
  saveBrand: (id: string | null, input: BrandInput) => apiRequest<Saved & { brand: Brand }>(id ? `${market}/brands/${id}` : `${market}/brands`, send(id ? "PUT" : "POST", input)),
  setBrandStatus: (id: string, status: Brand["status"]) => apiRequest<Saved>(`${market}/brands/${id}/status`, send("PATCH", { status })),
  campaigns: () => apiRequest<{ campaigns: Campaign[] }>(campaigns),
  // Deleting and bringing back: the Super Admin only.
  deletedCampaigns: () => apiRequest<{ campaigns: Campaign[] }>(`${campaigns}?deleted=1`),
  deleteCampaign: (id: string) => apiRequest<Saved>(`${campaigns}/${id}`, send("DELETE")),
  restoreCampaign: (id: string) => apiRequest<Saved>(`${campaigns}/${id}/restore`, send("POST")),
  deleteEnquiry: (id: string) => apiRequest<Saved>(`${market}/brand-enquiries/${id}`, send("DELETE")),
  deleteBrand: (id: string) => apiRequest<Saved>(`${market}/brands/${id}`, send("DELETE")),
  results: (id: string) => apiRequest<AdvertResults>(`${campaigns}/${id}/results`),
  saveCampaign: (id: string | null, input: CampaignInput) => apiRequest<Saved & { campaign: { _id: string } }>(id ? `${campaigns}/${id}` : campaigns, send(id ? "PUT" : "POST", input)),
  step: (id: string, step: CampaignStep) => apiRequest<Saved>(`${campaigns}/${id}/${step}`, send("POST")),
  payLink: (id: string) => apiRequest<PayLinkAnswer>(`${campaigns}/${id}/pay-link`, send("POST")),
  sendResultsLink: (id: string) => apiRequest<ResultsLinkAnswer>(`${campaigns}/${id}/results-link`, send("POST")),
  newResultsLink: (id: string) => apiRequest<ResultsLinkAnswer>(`${campaigns}/${id}/results-link/new`, send("POST")),
  sendBack: (id: string, reason: string) => apiRequest<Saved>(`${campaigns}/${id}/send-back`, send("POST", { reason })),
  move: (id: string, start: string) => apiRequest<Saved>(`${campaigns}/${id}/move`, send("POST", { start })),
  cancel: (id: string, reason: string) => apiRequest<Saved>(`${campaigns}/${id}/cancel`, send("POST", { reason })),

  payments: () => apiRequest<{ campaigns: PayableCampaign[] }>(payments),
  confirmPayment: (id: string, input: PaymentInput) => apiRequest<Saved>(`${payments}/${id}/confirm`, send("POST", input)),
  undoPayment: (id: string, reason: string) => apiRequest<Saved>(`${payments}/${id}/undo`, send("POST", { reason })),
};
