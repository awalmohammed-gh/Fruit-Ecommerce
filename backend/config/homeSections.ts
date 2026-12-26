/**
 * The home page's sections that staff can hide (2026-12-22 redesign; "services" and "officialStore" and the new order
 * added the same day; "brandSlide", the hero's slide for brands, 2026-12-26), in the order shoppers see them, and the starting values of
 * their settings (Admin → Settings → Homepage sections, SiteContent.home). The storefront has the same list
 * (frontend/src/utils/homeSections.ts). Changing a key here needs the same change there.
 */
export const HOME_SECTIONS = [
  'brandSlide', 'deals', 'affordable', 'recent', 'sponsored', 'services', 'officialStore', 'popular', 'brandInvite', 'vegetables', 'grains', 'fruits',
  'meatFish', 'vendors', 'explore',
] as const;
export type HomeSection = typeof HOME_SECTIONS[number];

export const HOME_DEFAULTS = {
  /** "Only 3 left" at or below this many; above it, the exact count ("18 in stock"). */
  lowStockAt: 5,
  /** Affordable Finds: listings whose price is in this range (GH₵), inclusive. */
  affordableMin: 5,
  affordableMax: 50,
  /** How many products each row shows. */
  perSection: 12,
} as const;

/** The limits the settings must stay within (validated in middleware/validateContent.ts and the schema). */
export const HOME_LIMITS = { lowStockAt: [1, 100], price: [0, 100_000], perSection: [4, 24] } as const;
