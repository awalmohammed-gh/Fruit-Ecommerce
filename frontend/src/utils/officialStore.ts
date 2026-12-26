/**
 * Default profile text for GreenFarm's own store. Its record has no description, business category or location
 * saved, which left gaps on its directory card and shop page. Used by components/common/VendorCard,
 * components/vendor/StoreCover and components/vendor/StoreAbout; the server's page titles and descriptions
 * (backend/services/seo.ts) use the same description.
 * Only the official store gets these, and only for fields it leaves empty: independent sellers always show exactly
 * what they saved. storeCover gives the official store the market photo as its cover (the vendors page's cards).
 */
import type { PublicVendor } from "../frontApisRoute/vendors";

export const OFFICIAL_STORE_DEFAULTS = {
  description: "Fresh produce, pantry staples and everyday groceries from GreenFarm, delivered across Ghana.",
  businessCategory: "Groceries",
  location: "Accra, Ghana",
} as const;

/** The store's cover photo, the market photo for GreenFarm's own store without one, or "" (a soft pattern shows). */
export const storeCover = (vendor: PublicVendor) => vendor.coverImage || (vendor.official ? "/content/market-hero.jpg" : "");

/**
 * The vendor with GreenFarm's default description, category and location filled in where they are empty, when it
 * is the official store; any other vendor is returned unchanged.
 */
export function withStoreDefaults<T extends PublicVendor>(vendor: T): T {
  if (!vendor.official) return vendor;
  return {
    ...vendor,
    description: vendor.description || OFFICIAL_STORE_DEFAULTS.description,
    businessCategory: vendor.businessCategory || OFFICIAL_STORE_DEFAULTS.businessCategory,
    location: vendor.location || OFFICIAL_STORE_DEFAULTS.location,
  };
}
