/**
 * The home page's sections (in the order shoppers see them) and their settings (Admin → Settings → Homepage sections). Mirrors
 * backend/config/homeSections.ts: the server validates and stores them; these defaults are used until the settings
 * arrive, so a card never waits for them.
 */
export const HOME_SECTIONS = [
  { key: "brandSlide", label: "Advertise your brand slide (in the top slider)" },
  { key: "deals", label: "Flash Deals" },
  { key: "affordable", label: "Affordable Finds" },
  { key: "recent", label: "Recently Viewed" },
  { key: "sponsored", label: "Sponsored Products" },
  { key: "services", label: "Explore our services and main categories" },
  { key: "officialStore", label: "Official Store (paid adverts)" },
  { key: "popular", label: "Popular Products" },
  { key: "brandInvite", label: "Advertise your brand banner (invites businesses; not on phones)" },
  { key: "vegetables", label: "Fresh Vegetables & Herbs" },
  { key: "grains", label: "Rice, Grains & Foodstuffs" },
  { key: "fruits", label: "Fresh Fruits" },
  { key: "meatFish", label: "Meat, Fish & Seafood" },
  { key: "vendors", label: "Shop by Vendor" },
  { key: "explore", label: "More Products to Explore" },
] as const;
export type HomeSection = typeof HOME_SECTIONS[number]["key"];

export interface HomeSettings {
  /** "Only 3 left" at or below this many; above it the exact count. */
  lowStockAt: number;
  affordableMin: number;
  affordableMax: number;
  perSection: number;
  hidden: HomeSection[];
}

export const HOME_DEFAULTS: HomeSettings = { lowStockAt: 5, affordableMin: 5, affordableMax: 50, perSection: 12, hidden: [] };

/** The saved settings, or the defaults for any that haven't loaded (older content has no `home` block yet). */
export const homeSettings = (saved?: Partial<HomeSettings> | null): HomeSettings => ({ ...HOME_DEFAULTS, ...saved });
