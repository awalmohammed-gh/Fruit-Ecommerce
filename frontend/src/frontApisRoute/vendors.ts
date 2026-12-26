/**
 * Vendor API client: the public seller directory and profiles, seller onboarding, the seller workspace and platform
 * review. Feature: marketplace vendors. Every call uses the existing cookie-aware API client (./client.ts).
 * Public calls (publicVendorsApi) need no sign-in and only ever receive allowlisted public fields; the server decides
 * which sellers are visible. Workspace and platform calls are authorized by the server on every request.
 * Seller Center Phase B moved applying to sell (POST /vendors/apply) to ./sellerApplication.ts, with the draft and
 * upload calls of the guided application.
 */
import { apiRequest, uploadRequest } from "./client";
import { toQuery } from "./products";
import { inboxQuery, type InboxFilter, type InboxNotice, type InboxPage } from "./inbox";
import type { OptionInput } from "../utils/optionForm";
import type { PreordersSuspended } from "./preorders";
import type { Availability, ProductVariant, TransportType } from "../types";
import type { MoneyState } from "./earnings";
import type { SellerBadgeCounts } from "../utils/navBadges";
import type { ActionList, TaskStatus } from "../utils/actionCenter";
import type { ChangeMarks } from "../utils/liveChanges";

export type SellerStatus = "pending" | "approved" | "rejected" | "suspended";
export const sellerStatusLabel: Record<SellerStatus, string> = {
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
  suspended: "Suspended",
};

export interface SellerProfile {
  slug: string;
  name: string;
  description: string;
  location: string;
  businessCategory: string;
  logo: string;
  coverImage: string;
}
/** A small in-stock product thumbnail on a directory card. */
export interface VendorProductPreview { _id: string; name: string; slug?: string; image: string }
/** Public seller data, as the directory, profile and product cards receive it. */
export type PublicVendor = { slug: string; name: string; verified: boolean } & Partial<Omit<SellerProfile, "slug" | "name">> & {
  /** True only for GreenFarm's own store. */
  official?: boolean;
  /** When the seller joined GreenFarm (profile only). */
  joinedAt?: string;
  /** Up to three in-stock listings (directory only). */
  products?: VendorProductPreview[];
  catalogueStats?: { productCount: number; reviewCount: number; rating: number };
  /** Profile only: followers and seller scores (backend services/vendorStanding.ts). */
  standing?: SellerStanding;
};
/**
 * A store's followers and scores. Scores are 0 to 100 and null while the store is a new seller (fewer than five
 * finished orders in 90 days) or has nothing to measure; readyHours is the usual time from order to packed.
 */
export interface SellerStanding {
  followers: number;
  newSeller: boolean;
  sellerScore: number | null;
  quality: number | null;
  speedScore: number | null;
  readyHours: number | null;
  /** Per cent of finished orders the store cancelled or didn't confirm in time (a response cached before 2026-12-22 leaves it out). */
  cancellationRate?: number | null;
  rating: number;
  reviewCount: number;
  orders: number;
}
/** A category the seller lists in, with its number of public listings. */
export interface VendorCategoryCount { slug: string; count: number }
export interface PublicVendorProfile {
  vendor: PublicVendor;
  categories: VendorCategoryCount[];
  productCount?: number;
}
export interface Seller extends SellerProfile {
  status: SellerStatus;
  operationalStatus?: "active" | "paused";
  selfService?: boolean;
  profileCompletedAt?: string;
  reviewReason?: string;
  /** A trusted seller's listings go live without GreenFarm's review (Phase 10). */
  trustedSeller?: boolean;
  /** How many seller agreements have new wording the owner hasn't accepted. Only sent to the owner. */
  agreementsToAccept?: number;
  permissions: string[];
}
/** One seller agreement (GET /vendors/:slug/agreements). acceptedAt is null while the current wording isn't accepted. */
export interface SellerAgreementState { key: string; title: string; version: string; summary: string; points: string[]; acceptedAt: string | null }
export type SellerProfileInput = Omit<SellerProfile, "slug" | "name"> & {
  businessName: string;
};
/** A listing as the seller workspace sees it (GET /vendors/:slug/products and /products/:id). */
export interface SellerProduct {
  _id: string;
  name: string;
  slug?: string;
  description: string;
  category: string;
  unit: string;
  image: string;
  gallery?: string[];
  storage?: string;
  isOrganic?: boolean;
  price: number;
  /** The "was" price; above price means the listing is on sale. */
  originalPrice: number;
  discount: number;
  /** The total across the options on sale; price and unit are those of the cheapest one in stock. */
  stock: number;
  /** Every selling option, including ones switched off. */
  variants?: ProductVariant[];
  /** What it is ("rice", "eggs"). Listings from before types existed have none. */
  productType?: string;
  publicationStatus?: "draft" | "published" | "archived";
  moderationStatus?: "pending" | "approved" | "rejected" | "removed";
  /** GreenFarm's reason for a rejection or removal (Phase 10). Only the seller's team sees it. */
  moderationNote?: string;
  createdAt?: string;
  updatedAt?: string;
}
export interface SellerProductInput {
  name: string;
  description: string;
  category: string;
  image: string;
  /** What it is ("rice", "eggs"). Sent when it was chosen or changed. */
  productType?: string;
  /** The selling options that are new or changed (utils/optionForm.ts); ones left out stay as they are. */
  variants?: OptionInput[];
  isOrganic?: boolean;
  storage?: string;
  gallery?: string[];
  publicationStatus: "draft" | "published" | "archived";
}
/** Listing states for the products page; "all" leaves archived listings out. */
export type SellerListingState = "all" | "live" | "draft" | "review" | "rejected" | "archived" | "removed";
export interface SellerProductQuery {
  q?: string;
  listing?: SellerListingState;
  category?: string;
  stock?: "in" | "low" | "out" | "restock";
  onSale?: boolean;
  sort?: string;
  page?: number;
  limit?: number;
}
export interface SellerProductStats {
  total: number; inStock: number; lowStock: number; outOfStock: number; onSale: number;
  stockUnits: number; inventoryValue: number; lowStockBelow: number;
}
export interface Paged { page: number; limit: number; total: number; totalPages: number }
export interface SellerOrderItem { product: string; variant?: string; name: string; image: string; unit: string; price: number; quantity: number; /** GreenFarm's percentage on it; only with earnings:read. */ commissionRate?: number;
  /** What is left of it now, on the order's own page and only with catalog:read; null when it was taken off sale. */ stock?: { left: number; lowBelow: number; availability?: Availability } | null }
/** A row of the seller's order list. No customer details are ever included. */
export interface SellerOrder {
  _id: string;
  number: string;
  status: string;
  subtotal: number;
  total: number;
  fulfilment?: "delivery" | "pickup";
  deliveryStatus?: string | null;
  isPaid?: boolean;
  createdAt: string;
  items: SellerOrderItem[];
}
/** Stages for the orders page (?stage=). */
export type SellerOrderStage = "all" | "preorders" | "needs-action" | "in-progress" | "completed" | "cancelled";
/** One order in detail: the customer's first name and delivery area only (GreenFarm riders deliver). */
export interface SellerOrderDetail {
  _id: string;
  number: string;
  status: string;
  items: SellerOrderItem[];
  subtotal: number;
  isPaid: boolean;
  fulfilment: "delivery" | "pickup";
  deliveryStatus: string | null;
  cancelReason?: string;
  createdAt: string;
  timeline: { status: string; at: string }[];
  customer: { firstName: string };
  deliveryArea: string | null;
  riderAssigned: boolean;
  /**
   * The GreenFarm rider who has the order or delivered it: the first name, and the phone number only while they have it
   * and this member may change orders. Null when no rider has it.
   */
  rider: { active: boolean; firstName: string; transport: TransportType | null; phone?: string; pickedUpAt: string | null; deliveredAt: string | null } | null;
  canUpdate: boolean;
  /** GreenFarm's part, refunds taken from the seller (below zero) and what is left; only with earnings:read. */
  earnings?: { commission: number; refunds: number; receive: number };
  /**
   * Where the seller's part is now; only with earnings. state is null until the order is delivered and paid for, and
   * while GreenFarm doesn't pay sellers through the app yet (open). at: when the waiting days end, or when it was sent.
   */
  payout?: { open: boolean; holdDays: number; state: MoneyState | null; at: string | null };
  /** A pre-order: what the customer agreed to, what is expected now, and the options whose goods are here (ready). */
  preorder?: { agreedFrom: string; agreedTo?: string | null; expectedFrom: string; expectedTo?: string | null; readyAt: string | null; ready: string[] };
}
export type SellerOrderAction = "Confirmed" | "Packed" | "Cancelled";
/** Why a seller can't supply a pre-order; the customer reads it as a sentence the server writes. */
export type PreorderCancelReason = "not-supplied" | "quality" | "shortage" | "other";
/** The seller dashboard overview (GET /vendors/:slug/overview). A section is null when the member lacks its permission. */
export interface SellerOverview {
  products: { total: number; active: number; awaitingReview: number; drafts: number; lowStock: number; outOfStock: number; lowStockBelow: number } | null;
  orders: { total: number; open: number; needsAction: number; preorders?: number; completed: number; cancelled: number } | null;
  /** Product value of orders not cancelled, before fees. Not a settled amount or a payout. */
  sales: { grossSales: number } | null;
  recentOrders: { _id: string; number: string; status: string; subtotal: number; itemCount: number; createdAt: string }[] | null;
  activity: SellerActivity[] | null;
  /** Followers and seller scores, as shoppers see them (older responses leave it out). */
  standing?: SellerStanding;
}
export interface SellerActivity {
  _id: string;
  action: string;
  status?: string;
  operationalStatus?: string;
  moderationStatus?: string;
  /** GreenFarm's stated reason for a moderation decision or trust change (Phase 10). */
  reason?: string;
  trusted?: boolean;
  targetProductId?: string;
  targetOrderId?: string;
  /** The listing's name, when the event names one of this seller's listings. */
  productName?: string;
  createdAt: string;
}
/** Sales figures for one seller (GET /vendors/:slug/analytics?days=). Cancelled orders never count as sales. */
export interface SellerAnalytics {
  /** All-time counts, kept from the first seller analytics. */
  orders: number;
  delivered: number;
  cancelled: number;
  /** Pre-orders still waiting for goods. They count as sales once confirmed. */
  preorders?: number;
  paidProductSubtotal: number;
  /** The chosen period. orders and grossSales leave cancelled orders out; grossSales is before fees, not a payout. */
  period: { days: SellerAnalyticsDays; orders: number; cancelled: number; grossSales: number; averageOrder: number };
  /** One entry per day of the period, oldest first, days without orders included (UTC, which is Ghana time). */
  daily: { date: string; orders: number; sales: number }[];
  topProducts: { productId: string; name: string; quantity: number; sales: number }[];
}
export type SellerAnalyticsDays = 7 | 30 | 90;
export type SellerStaffRole = "manager" | "catalog" | "fulfilment";
/** Someone with access to the business. Pending invitations are not listed (that would reveal who has an account). */
export interface SellerMember {
  _id: string;
  role: SellerStaffRole | "owner";
  status: "active" | "revoked";
  active: boolean;
  /** Unset means the role's standard rights. */
  permissions?: string[];
  name: string;
  email: string;
}
/** A notice for the seller's team (Phase 9): orders, stock, listing reviews, money... Read state is the member's own. */
export interface SellerNotification extends InboxNotice {
  type: "vendor-order" | "vendor-stock" | "vendor-listing" | "vendor-promotion" | string;
  /** A page in this seller workspace, e.g. /seller/farm-a/orders/123. */
  link: string;
  /** Asks the owner to accept the seller agreement, not accepted yet. */
  actionRequired: boolean;
}
export interface SellerInvitation {
  _id: string;
  role: string;
  vendor: { name: string; slug: string };
}
export interface SellerReviewRow {
  _id: string;
  name: string;
  slug: string;
  location: string;
  status: SellerStatus;
  createdAt?: string;
}
export interface SellerReview {
  vendor: SellerReviewRow & Partial<SellerProfile> & { reviewReason?: string; trustedSeller?: boolean; preordersSuspended?: PreordersSuspended | null };
  administration: {
    email?: string;
    phone?: string;
    whatsapp?: string;
    registrationNumber?: string;
    registrationCountry?: string;
    verificationStatus?: string;
    /** Seller Center Phase B/C: the guided application's private location and terms acceptance. */
    region?: string;
    city?: string;
    address?: string;
    digitalAddress?: string;
    pickupNotes?: string;
    termsAcceptedAt?: string;
    termsVersion?: string;
    /** Verification documents, by kind and file details only; open one with vendorReviewApi.documentLink. */
    documents?: SellerReviewDocument[];
  } | null;
  /** atSeller: orders still at the shop, which a suspension asks about; open: every order not delivered or cancelled. */
  openOrders?: { atSeller: number; open: number };
}
/** Suspending a seller with orders still at their shop: cancel them (customers told) or keep them for staff. */
export type SuspendedOrders = "cancel" | "keep";
export interface SellerReviewDocument {
  /** ghana-card: the older form; id-front, id-back and other come from sellers approved through the new onboarding. */
  kind: "ghana-card" | "business-certificate" | "id-front" | "id-back" | "other";
  format: "jpg" | "png" | "pdf";
  name: string;
  bytes: number;
  uploadedAt: string;
  /** The server's malware scan: a pending document opens only after the operator confirms; a rejected one never. */
  check?: DocumentCheck;
}
/** approved: scanned clean. pending: not scanned yet (stored privately). rejected: the scan found something; removed. */
export type DocumentCheck = "approved" | "pending" | "rejected";
/** Asks before opening a document that hasn't passed a malware scan. */
export const confirmUnscanned = () => window.confirm(
  "This document hasn't passed a malware scan yet. Open it only if you can't wait for the scan; the opening will be recorded. Open it now?",
);

const workspace = (slug: string) => `/vendors/${encodeURIComponent(slug)}`;
export interface VendorDirectoryQuery {
  q?: string;
  page?: number;
  category?: string;
  location?: string;
  minRating?: string;
  sort?: string;
}
export const publicVendorsApi = {
  list: (query: { q?: string; page?: number; limit?: number; independent?: boolean; view?: "home" } = {}) =>
    apiRequest<{ vendors: PublicVendor[]; hasNext: boolean }>(`/vendors${toQuery(query)}`),
  directory: (query: VendorDirectoryQuery) =>
    // pages: how many pages the filtered list fills, total: how many stores match (vendors page redesigns; older
    // responses leave them out).
    apiRequest<{ vendors: PublicVendor[]; hasNext: boolean; pages?: number; total?: number; locations?: string[] }>(`/vendors${toQuery({ ...query, view: "directory" })}`),
  /** The profile page's data: the public profile plus the seller's categories. 404 for a missing or hidden seller. */
  profile: (slug: string) => apiRequest<PublicVendorProfile>(`${workspace(slug)}/profile`),
};
const json = (method: "POST" | "PATCH", input: unknown) => ({
  method,
  body: JSON.stringify(input),
});

export const sellerApi = {
  mine: () => apiRequest<{ vendors: Seller[] }>("/vendors/mine"),
  /** When the signed-in user's memberships or businesses last changed, whatever their status (hooks/useLiveChanges.ts). */
  mineChanges: () => apiRequest<{ changes: ChangeMarks }>("/vendors/mine/changes"),
  /** Dashboard figures for one business the signed-in user belongs to. */
  overview: (slug: string) => apiRequest<SellerOverview>(`${workspace(slug)}/overview`),
  /** The workspace sidebar's waiting-work counts (only those the member's role covers). */
  badges: (slug: string) => apiRequest<{ badges: SellerBadgeCounts }>(`${workspace(slug)}/badges`),
  /** "Needs Your Attention" on the Home page: this business's work, by the member's permissions. Links are relative to the workspace. */
  attention: (slug: string, status: TaskStatus, limit: number) => apiRequest<ActionList>(`${workspace(slug)}/attention?status=${status}&limit=${limit}`),
  /** When this business's areas the member may see last changed: times only (hooks/useLiveChanges.ts). */
  changes: (slug: string) => apiRequest<{ changes: ChangeMarks }>(`${workspace(slug)}/changes`),
  invitations: () =>
    apiRequest<{ invitations: SellerInvitation[] }>("/vendors/invitations"),
  acceptInvitation: (id: string) =>
    apiRequest<{ slug: string }>(
      `/vendors/invitations/${encodeURIComponent(id)}/accept`,
      json("POST", {}),
    ),
  saveProfile: (slug: string, input: SellerProfileInput) =>
    apiRequest<{ message: string }>(
      `${workspace(slug)}/profile`,
      json("PATCH", input),
    ),
  /** This business's listings, filtered and paged by the server. Archived ones only with listing "archived". */
  products: (slug: string, query: SellerProductQuery = {}) =>
    apiRequest<{ products: SellerProduct[]; pagination: Paged }>(`${workspace(slug)}/products${toQuery(query)}`),
  productStats: (slug: string) => apiRequest<{ stats: SellerProductStats }>(`${workspace(slug)}/products/stats`),
  product: (slug: string, id: string) =>
    apiRequest<{ product: SellerProduct }>(`${workspace(slug)}/products/${encodeURIComponent(id)}`),
  createProduct: (slug: string, input: SellerProductInput) =>
    apiRequest<{ product: SellerProduct }>(`${workspace(slug)}/products`, json("POST", input)),
  /** Saves only the fields given. Editing what shoppers read (name, photos...) sends it back for review. */
  updateProduct: (slug: string, id: string, input: Partial<SellerProductInput>) =>
    apiRequest<{ product: SellerProduct }>(`${workspace(slug)}/products/${encodeURIComponent(id)}`, json("PATCH", input)),
  /** The seller's "delete": archives the listing. Restore it with updateProduct({ publicationStatus: "draft" }). */
  archiveProduct: (slug: string, id: string) =>
    apiRequest<{ product: SellerProduct }>(`${workspace(slug)}/products/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /**
   * Uploads a listing photo ("product"), the logo ("profile") or the cover ("cover") to this business's image folder.
   * Limits per kind: utils/uploadRules.ts (product-image, vendor-logo, vendor-cover).
   */
  uploadImage: (slug: string, kind: "product" | "profile" | "cover", file: File, onProgress?: (percent: number) => void) => {
    const body = new FormData();
    body.append("image", file);
    return uploadRequest<{ url: string }>(`${workspace(slug)}/uploads/${kind}-image`, body, onProgress);
  },
  /** Orders newest first, 50 at a time (before = the cursor). Works for a suspended business too. */
  history: (slug: string, before?: string, stage: SellerOrderStage = "all") =>
    apiRequest<{ orders: SellerOrder[]; nextCursor: string | null }>(
      `${workspace(slug)}/history${toQuery({ before, stage: stage === "all" ? undefined : stage })}`,
    ),
  order: (slug: string, id: string) =>
    apiRequest<{ order: SellerOrderDetail }>(`${workspace(slug)}/history/${encodeURIComponent(id)}`),
  /** reason: only when cancelling an order still waiting on pre-order. */
  updateOrder: (slug: string, id: string, status: SellerOrderAction, reason?: PreorderCancelReason) =>
    apiRequest<{ order: Pick<SellerOrder, "_id" | "number" | "status"> }>(
      `${workspace(slug)}/orders/${encodeURIComponent(id)}/status`,
      json("PATCH", { status, reason }),
    ),
  analytics: (slug: string, days: SellerAnalyticsDays = 30) =>
    apiRequest<SellerAnalytics>(`${workspace(slug)}/analytics${toQuery({ days })}`),
  members: (slug: string) => apiRequest<{ members: SellerMember[] }>(`${workspace(slug)}/members`),
  /** Always answers the same way, whether or not the email belongs to an account. */
  invite: (slug: string, email: string, role: SellerStaffRole, permissions?: string[]) =>
    apiRequest<{ message: string }>(`${workspace(slug)}/members/invitations`, json("POST", { email, role, permissions })),
  /** Ends an invitation nobody accepted yet. Always answers the same way too. */
  cancelInvitation: (slug: string, email: string) =>
    apiRequest<{ message: string }>(`${workspace(slug)}/members/invitations/cancel`, json("POST", { email })),
  changeMember: (slug: string, memberId: string, change: { role: SellerStaffRole; permissions?: string[] } | { status: "revoked" }) =>
    apiRequest<{ message: string }>(`${workspace(slug)}/members/${encodeURIComponent(memberId)}`, json("PATCH", change)),
  /** This member's notices for the business, newest first, 20 at a time (before = the cursor), by kind, unread or words. */
  notifications: (slug: string, filter: InboxFilter = {}) =>
    apiRequest<InboxPage<SellerNotification>>(`${workspace(slug)}/notifications${inboxQuery(filter)}`),
  agreements: (slug: string) => apiRequest<{ agreements: SellerAgreementState[]; canAccept: boolean }>(`${workspace(slug)}/agreements`),
  /** The owner only; each at the version that was on screen. */
  acceptAgreements: (slug: string, accepted: { key: string; version: string }[]) =>
    apiRequest<{ message: string }>(`${workspace(slug)}/agreements`, json("POST", { accepted })),
  notificationCount: (slug: string) => apiRequest<{ unreadCount: number }>(`${workspace(slug)}/notifications/unread-count`),
  readNotification: (slug: string, id: string) =>
    apiRequest<{ unreadCount: number }>(`${workspace(slug)}/notifications/${encodeURIComponent(id)}/read`, json("PATCH", {})),
  readAllNotifications: (slug: string) =>
    apiRequest<{ unreadCount: number }>(`${workspace(slug)}/notifications/read-all`, json("PATCH", {})),
  unreadNotification: (slug: string, id: string) =>
    apiRequest<{ unreadCount: number }>(`${workspace(slug)}/notifications/${encodeURIComponent(id)}/unread`, json("PATCH", {})),
  /** Deletes notices from this member's inbox only (1 to 100). */
  dismissNotifications: (slug: string, ids: string[]) =>
    apiRequest<{ deleted: number; unreadCount: number }>(`${workspace(slug)}/notifications/dismiss`, json("PATCH", { ids })),
  settings: (slug: string) => apiRequest<{ settings: { lowStockThreshold: number } }>(`${workspace(slug)}/settings`),
  saveSettings: (slug: string, lowStockThreshold: number) =>
    apiRequest<{ settings: { lowStockThreshold: number } }>(`${workspace(slug)}/settings`, json("PATCH", { lowStockThreshold })),
};

export const vendorReviewApi = {
  list: (status: SellerStatus | "all", before?: string) =>
    apiRequest<{ vendors: SellerReviewRow[]; nextCursor: string | null }>(
      `/admin/vendors?status=${status}${before ? `&before=${encodeURIComponent(before)}` : ""}`,
    ),
  detail: (id: string) =>
    apiRequest<SellerReview>(`/admin/vendors/${encodeURIComponent(id)}`),
  /** A suspension needs a reason and, when orders are still at the shop, openOrders; it answers what happened to them. */
  review: (id: string, status: SellerStatus, reason: string, openOrders?: SuspendedOrders) =>
    apiRequest<{ vendor: SellerReview["vendor"]; openOrders?: { cancelled: number; open: number } }>(
      `/admin/vendors/${encodeURIComponent(id)}/status`,
      json("PATCH", { status, reason, ...(openOrders && { openOrders }) }),
    ),
  /**
   * Seller Center Phase C: a link to one private verification document that works for five minutes. Needs
   * vendors:manage; the server records each opening in the seller's activity log.
   */
  documentLink: (id: string, kind: SellerReviewDocument["kind"], acceptUnscanned = false) =>
    apiRequest<{ url: string; expiresAt: string; scan: DocumentCheck }>(
      `/admin/vendors/${encodeURIComponent(id)}/documents/${kind}${acceptUnscanned ? "?unscanned=accept" : ""}`,
    ),
  /**
   * Phase 10: marks a seller as trusted (its new listings and content edits skip review) or not.
   * Needs vendors:manage; the backend requires a reason and records it in the seller's activity.
   */
  trust: (id: string, trusted: boolean, reason: string) =>
    apiRequest<{ vendor: { _id: string; trustedSeller: boolean } }>(
      `/admin/vendors/${encodeURIComponent(id)}/trust`,
      json("PATCH", { trusted, reason }),
    ),
};
