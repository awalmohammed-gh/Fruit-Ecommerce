import { apiRequest } from "./client";
import type { HomeSettings } from "../utils/homeSections";

// Storefront content managed from Admin → Storefront: hero, banners, section text, ads and store details.

export interface HeroSlide {
  _id?: string;
  image: string; label: string; heading: string; highlight: string; description: string;
  primaryText: string; primaryLink: string; secondaryText: string; secondaryLink: string;
  active: boolean;
}
export interface Advert { active: boolean; label: string; title: string; description: string; points: string[]; ctaText: string; ctaLink: string; image: string }
export interface SectionHeading { eyebrow: string; heading: string; description: string }
export interface StoreInfo { description: string; address: string; phone: string; email: string }
/** One more message for the announcement bar, taking turns with the first; link optional. */
export interface AnnouncementMessage { text: string; link: string }
/** link, messages and seconds are missing from content saved before the bar could rotate. */
export interface Announcement { active: boolean; message: string; secondary: string; link?: string; messages?: AnnouncementMessage[]; seconds?: number }
export interface HomeSections { features: { title: string; description: string }[]; categories: SectionHeading; popular: SectionHeading }
// favicon: empty for the built-in /favicon.png.
export interface SeoSettings { siteName: string; defaultTitle: string; defaultDescription: string; socialImage: string; favicon: string }
export interface HeroSettings { mode: "single" | "slider"; autoplaySeconds: number; single: HeroSlide; slides: HeroSlide[] }

/** The admin's full copy, inactive parts included. */
export interface SiteContent {
  store: StoreInfo; announcement: Announcement; hero: HeroSettings; sections: HomeSections; home: HomeSettings;
  ads: { partner: Advert; newsletter: Advert };
  seo: SeoSettings;
  updatedAt: string;
}
export type ContentBlock = "store" | "announcement" | "hero" | "sections" | "home" | "ads" | "seo";

export const PLACEMENTS = [
  { value: "home-top", label: "Homepage top", where: "Home page, after Popular Products" },
  { value: "home-middle", label: "Homepage middle", where: "Home page, after Fresh Fruits" },
  { value: "home-bottom", label: "Homepage bottom", where: "Home page, above More Products to Explore" },
  { value: "products", label: "Products page", where: "Top of the product list (all groceries)" },
  { value: "category", label: "Category page", where: "Top of the product list for a category" },
] as const;
export type Placement = typeof PLACEMENTS[number]["value"];
export const placementLabel = (value: Placement) => PLACEMENTS.find((placement) => placement.value === value)?.label ?? value;

export interface StoreBanner {
  _id: string; placement: Placement; category: string;
  badge: string; title: string; highlight: string; description: string; image: string; buttonText: string; buttonLink: string;
}
export interface AdminBanner extends StoreBanner {
  name: string; active: boolean; startsAt: string | null; endsAt: string | null; createdAt: string; updatedAt: string;
}
export type BannerInput = Omit<AdminBanner, "_id" | "createdAt" | "updatedAt">;

/** What shoppers see: only active, in-schedule content. */
export interface PublicContent {
  store: StoreInfo;
  announcement: Announcement | null;
  hero: { autoplaySeconds: number; slides: HeroSlide[] };
  sections: HomeSections;
  /** Missing until the server sends it (older deployments): use homeSettings() from utils/homeSections. */
  home?: HomeSettings;
  ads: { partner: Advert | null; newsletter: Advert | null };
  seo: SeoSettings;
  banners: StoreBanner[];
}

const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });

// The CDN keeps a shared copy of the public content for up to a minute (backend middleware/cache.ts).
// fresh: a one-off address the CDN hasn't stored, for the admin's own tab right after saving.
const freshQuery = (fresh: boolean) => (fresh ? `?fresh=${Date.now()}` : "");

export const contentApi = {
  site: (fresh = false) => apiRequest<PublicContent>(`/content${freshQuery(fresh)}`),
};

export const contentAdminApi = {
  get: () => apiRequest<{ content: SiteContent }>("/admin/content"),
  save: <K extends ContentBlock>(block: K, value: SiteContent[K]) =>
    apiRequest<{ message: string; content: SiteContent }>(`/admin/content/${block}`, json("PUT", value)),
  banners: () => apiRequest<{ banners: AdminBanner[] }>("/admin/banners"),
  createBanner: (input: BannerInput) => apiRequest<{ message: string; banner: AdminBanner }>("/admin/banners", json("POST", input)),
  updateBanner: (id: string, input: BannerInput) => apiRequest<{ message: string; banner: AdminBanner }>(`/admin/banners/${encodeURIComponent(id)}`, json("PUT", input)),
  setBannerActive: (id: string, active: boolean) => apiRequest<{ message: string; banner: AdminBanner }>(`/admin/banners/${encodeURIComponent(id)}/status`, json("PATCH", { active })),
  removeBanner: (id: string) => apiRequest<{ message: string }>(`/admin/banners/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
