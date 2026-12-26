/**
 * Paid adverts (2026-12-22): Product Boosts (Sponsored Products) and Official Store adverts (the "<Store> Official
 * Store" row on the home page). Module: promotions API.
 * - Sellers (/api/vendors/:slug/boosts): see packages and their boosts (catalog:read); buy, type a one-time code, check
 *   or cancel a payment (the owner only). Prices are never sent from here: the server takes them from the package.
 * - Staff (/api/admin/marketplace/boosts): the list and stopping a boost (marketplace:manage); packages, prices and
 *   deleting (Super Admin only).
 * - Shoppers: /api/home/sponsored (Sponsored Products; also for one category or search), /api/home/official-store (one
 *   paid store and its products) and /api/home/sponsored-stores (the Vendors page). /api/home/boost-plans: the packages
 *   on sale, for /promote.
 * Paystack is called by the server only; no payment key is ever in the browser.
 */
import type { Product } from "../types";
import type { SponsoredWhere } from "../utils/sponsoredPlaces";
import { apiRequest } from "./client";
import { toQuery } from "./products";
import type { PublicVendor } from "./vendors";

export type BoostStatus = "awaiting-payment" | "active" | "ended" | "failed" | "cancelled" | "stopped" | "problem";
export type BoostKind = "product" | "store";
export type BoostPlace = "home" | "category" | "search" | "detail" | "vendors" | "vendorsearch" | "suggest";
/** How often shoppers saw and opened a boost so far, in all and in each place where it was seen (utils/boostCounts.ts). */
export interface BoostResults { views: number; clicks: number; places: { place: BoostPlace; views: number; clicks: number }[] }
/** places: where its boosts are shown; missing in packages saved before 2026-12-23 (utils/boostPlaces.ts placesOf). */
export interface BoostPackage { _id: string; name: string; days: number; price: number; active?: boolean; description?: string; recommended?: boolean; places?: BoostPlace[] }
/** A Product Boost (kind "product") or an Official Store advert (kind "store": no product, the store's name instead). */
export interface ProductBoost {
  _id: string; kind: "product" | "store"; vendorId: string | { _id: string; name: string; slug: string };
  product?: string; productName?: string; storeName?: string;
  /** Staff only: what deleting it does; null: it can't be deleted yet. */
  deletion?: "erased" | "hidden" | null;
  /** The plan as it was bought. packageId: which one, to find it again; missing in boosts bought before 2026-12-23. */
  package: { packageId?: string; name: string; days: number; price: number; places?: BoostPlace[] }; status: BoostStatus; open?: boolean;
  startsAt: string | null; endsAt: string | null; note: string; by: string; createdAt: string;
  /** The seller's own list only. null: it never started, or it started before counting existed. */
  results?: BoostResults | null;
  payment: { method: "momo" | "earnings"; reference?: string; phone?: string; network?: string; paystackStatus?: string; paidAt: string | null };
}
export interface BoostProduct { _id: string; name: string; image: string; price: number; unit: string; stock: number; boosted: boolean }
export interface SellerBoosts {
  enabled: boolean; maxPerSeller: number; packages: BoostPackage[]; storePackages: BoostPackage[];
  /** Whether the home page shows each kind's row now; a plan that includes a hidden row can't be bought. */
  onHome: Record<BoostKind, boolean>;
  /** advertised: an Official Store advert is running or waiting. hasProducts: a live product in stock (needed to advertise). */
  store: { advertised: boolean; hasProducts: boolean };
  /** momo: mobile money is set up. earnings: what GreenFarm holds that a boost can be taken from, null while seller payments aren't open. */
  payWith: { momo: boolean; earnings: number | null };
  products: BoostProduct[]; boosts: ProductBoost[];
}
/** The card on the seller's Home page: running boosts (two at most, ending first on top) and what could be bought now. */
export interface BoostSummary {
  canBoost: Record<BoostKind, boolean>;
  runningCount: number;
  /** The promotional flyer for this member, or null: switched off, not the owner, or nothing it offers can be bought now. */
  flyer: BoostFlyer | null;
  running: (Pick<ProductBoost, "_id" | "kind" | "productName" | "storeName"> & { package: { name: string; days: number }; startsAt: string; endsAt: string; results: { views: number; clicks: number } | null })[];
}
/** One button of the flyer. to "view": this seller already has such a boost running, so it opens that instead of buying. */
export interface FlyerButton { kind: BoostKind; label: string; to: "boost" | "view" }
/** The flyer as it is drawn. image: "" is no picture. wide: a banner-shaped picture that fills the whole flyer. */
export interface BoostFlyer { headline: string; description: string; image: string; wide: boolean; version: number; buttons: FlyerButton[] }
/** What the Super Admin can change about it. */
export interface FlyerContent { headline: string; description: string; image: string; wide: boolean; product: { enabled: boolean; label: string }; store: { enabled: boolean; label: string } }
/** As saved. version: grows when what sellers see changes. updatedAt is missing until it is first saved. */
export interface FlyerSettings extends FlyerContent { enabled: boolean; version: number; updatedAt?: string; updatedBy?: string }
export type BoostAnswer = { state: "active" | "pending" | "code" | "failed" | "problem"; message: string; boost: ProductBoost | null };
/** seenPrice, seenDays and seenPlaces: what the page showed. The server uses the saved package and refuses when they differ. */
export interface BuyBoost { kind?: "store"; productId?: string; packageId: string; seenPrice: number; seenDays: number; seenPlaces: BoostPlace[]; method: "momo" | "earnings"; phone?: string; network?: string }
export interface BoostSettings { enabled: boolean; maxPerSeller: number; packages: BoostPackage[]; storePackages: BoostPackage[]; updatedBy?: string; updatedAt?: string }

/** A package as the Super Admin saves it: a new one has no ID yet. */
export type PackageInput = Omit<BoostPackage, "_id"> & { _id?: string };
/** Always saved together. seenUpdatedAt: which saved version the page showed (null: none), so an old page can't undo a newer change. */
export interface BoostSettingsInput { enabled: boolean; maxPerSeller: number; packages: PackageInput[]; storePackages: PackageInput[]; seenUpdatedAt: string | null }
/** Paid boosts of each package, by its ID. */
export type SoldPackages = Record<BoostKind, Record<string, number>>;
/** The paid Official Store row: the store (null while none has paid) and its products. */
export interface OfficialStore { store: { name: string; slug: string; logo: string } | null; products: Product[] }

/** "Kale", or "Lake Farm Official Store" for a store advert. */
export const advertName = (advert: Pick<ProductBoost, "kind" | "productName" | "storeName">) =>
  advert.kind === "store" ? `${advert.storeName ?? "Your store"} Official Store` : advert.productName ?? "";

const workspace = (slug: string) => `/vendors/${encodeURIComponent(slug)}/boosts`;
const post = (body: object = {}) => ({ method: "POST", body: JSON.stringify(body) });

export const boostsApi = {
  /** Anyone: the packages on sale now, for the page with all the plans (/promote). */
  plans: () => apiRequest<Record<BoostKind, BoostPackage[]>>("/home/boost-plans"),
  mine: (slug: string) => apiRequest<SellerBoosts>(workspace(slug)),
  summary: (slug: string) => apiRequest<BoostSummary>(`${workspace(slug)}/summary`),
  buy: (slug: string, input: BuyBoost) => apiRequest<BoostAnswer>(workspace(slug), post(input)),
  code: (slug: string, id: string, code: string) => apiRequest<BoostAnswer>(`${workspace(slug)}/${id}/code`, post({ code })),
  check: (slug: string, id: string) => apiRequest<{ state: BoostStatus; message: string; boost: ProductBoost }>(`${workspace(slug)}/${id}/check`, post()),
  cancel: (slug: string, id: string) => apiRequest<{ state: BoostStatus; message: string }>(`${workspace(slug)}/${id}/cancel`, post()),
  /** Takes an advert that is over off the seller's own list. */
  remove: (slug: string, id: string) => apiRequest<{ message: string }>(`${workspace(slug)}/${id}`, { method: "DELETE" }),
  sponsored: (limit: number) => apiRequest<{ products: Product[] }>(`/home/sponsored?limit=${limit}`),
  /** The ones for a category page or a search. */
  sponsoredFor: (where: SponsoredWhere) => apiRequest<{ products: Product[] }>(`/home/sponsored${toQuery({ ...where, limit: 4 })}`),
  /** At most one, for the page of this product. */
  sponsoredBeside: (product: Pick<Product, "_id" | "category">) => apiRequest<{ products: Product[] }>(`/home/sponsored${toQuery({ category: product.category, beside: product._id })}`),
  /** q: a search on the Vendors page. */
  sponsoredStores: (q = "") => apiRequest<{ vendors: PublicVendor[] }>(`/home/sponsored-stores${toQuery({ q })}`),
  officialStore: (limit: number) => apiRequest<OfficialStore>(`/home/official-store?limit=${limit}`),
  adminList: (status = "") => apiRequest<{ settings: BoostSettings; sold: SoldPackages; boosts: ProductBoost[]; onHome: Record<BoostKind, boolean>; payWith: { momo: boolean }; flyer: FlyerSettings | null }>(`/admin/marketplace/boosts${status ? `?status=${status}` : ""}`),
  saveSettings: (settings: BoostSettingsInput) => apiRequest<{ settings: BoostSettings; message: string }>("/admin/marketplace/boosts/settings", { method: "PUT", body: JSON.stringify(settings) }),
  /** seenUpdatedAt: which saved flyer the page showed (null: none), so an old page can't undo a newer change. */
  saveFlyer: (flyer: Omit<FlyerContent, "wide"> & { enabled: boolean; seenUpdatedAt: string | null }) => apiRequest<{ flyer: FlyerSettings; message: string }>("/admin/marketplace/boosts/flyer", { method: "PUT", body: JSON.stringify(flyer) }),
  deleteAdvert: (id: string) => apiRequest<{ message: string }>(`/admin/marketplace/boosts/${id}`, { method: "DELETE" }),
  restore: (id: string) => apiRequest<{ message: string }>(`/admin/marketplace/boosts/${id}/restore`, post()),
  stop: (id: string, reason: string) => apiRequest<{ message: string }>(`/admin/marketplace/boosts/${id}/stop`, post({ reason })),
};

/** What each status means, for sellers and staff. */
export const BOOST_STATUS: Record<BoostStatus, { tone: "success" | "info" | "warning" | "danger" | "neutral"; label: string }> = {
  "awaiting-payment": { tone: "warning", label: "Waiting for payment" },
  active: { tone: "success", label: "Running" },
  ended: { tone: "neutral", label: "Ended" },
  failed: { tone: "danger", label: "Payment failed" },
  cancelled: { tone: "neutral", label: "Cancelled" },
  stopped: { tone: "danger", label: "Stopped by GreenFarm" },
  problem: { tone: "warning", label: "Payment being checked" },
};
