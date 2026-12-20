/**
 * GreenFarm's main categories on the storefront: their order, a photo for any category that doesn't have its own
 * yet, and where the older category addresses now lead. Module: utils. Pure, no React.
 * Used by the round category tiles, the aisle shelves, the menus, the catalogue page, offers and the seller directory.
 * The slugs and order match backend/config/mainCategories.ts (the backend creates the categories themselves;
 * admins can still give each one its own photo, which always wins over the ones here).
 */
export const homeCategories: { slug: string; name: string; image: string; aliases?: string[] }[] = [
  { slug: "vegetables-herbs", name: "Vegetables & Herbs", image: "/content/category-fruits-vegetables.jpg", aliases: ["fruits-vegetables"] },
  { slug: "fresh-fruits", name: "Fresh Fruits", image: "" },
  { slug: "tubers-roots-plantain", name: "Tubers, Roots & Plantain", image: "" },
  { slug: "grains-cereals-legumes", name: "Grains, Cereals & Legumes", image: "/content/category-pantry-staples.jpg" },
  { slug: "meat-poultry", name: "Meat & Poultry", image: "/content/category-meat-seafood.jpg", aliases: ["meat-seafood"] },
  { slug: "fish-seafood", name: "Fish & Seafood", image: "" },
  { slug: "dairy-eggs", name: "Dairy & Eggs", image: "/content/category-dairy-eggs.jpg" },
  { slug: "cooking-ingredients", name: "Cooking Ingredients", image: "" },
  { slug: "packaged-foods-provisions", name: "Packaged Foods & Provisions", image: "", aliases: ["pantry-staples"] },
  { slug: "beverages", name: "Beverages", image: "/content/category-beverages.jpg", aliases: ["drinks"] },
  { slug: "bakery-snacks", name: "Bakery & Snacks", image: "/content/category-bakery.jpg", aliases: ["bakery", "snacks", "snacks-drinks"] },
];

/** The main categories' slugs, in storefront order. */
export const mainCategorySlugs = homeCategories.map((category) => category.slug);

const matching = (slug: string) => homeCategories.findIndex((item) => item.slug === slug || item.aliases?.includes(slug));

/** The category's own image, or the storefront's photo for it, or "" when there's neither. */
export const categoryPhoto = (category: { slug: string; image?: string }) =>
  category.image || homeCategories[matching(category.slug)]?.image || "";

/** Sorts categories into the storefront's order; any others follow in their original order. */
export function inHomeOrder<T extends { slug: string }>(categories: T[]) {
  const rank = (slug: string) => { const index = matching(slug); return index === -1 ? homeCategories.length : index; };
  return [...categories].sort((a, b) => rank(a.slug) - rank(b.slug));
}

// Older categories that GreenFarm retired: "" means there's no main category for it, so the whole catalogue.
const retired: Record<string, string> = {
  "fruits-vegetables": "vegetables-herbs", "pantry-staples": "packaged-foods-provisions", "meat-seafood": "meat-poultry",
  bakery: "bakery-snacks", snacks: "bakery-snacks", "snacks-drinks": "bakery-snacks", drinks: "beverages",
  "frozen-foods": "", "personal-care": "", "baby-care": "",
};

/**
 * Where an older category address now leads, so saved links and bookmarks keep working.
 * @returns the main category's slug, "" for the whole catalogue, or undefined when the slug wasn't retired.
 */
export const retiredCategory = (slug: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(retired, slug) ? retired[slug] : undefined;

/** A category as the storefront's menus and home page show it. photo is "" when there's none. */
export interface StorefrontCategory { slug: string; name: string; description: string; photo: string; productCount: number }

/** The store's active categories in storefront order, each with a photo where there is one. For menus and product forms. */
export function activeCategories(records: Parameters<typeof storefrontCategories>[0] = []): StorefrontCategory[] {
  // storefrontCategories also fills in main categories the store doesn't list.
  const active = new Set(records.map((record) => record.slug));
  return storefrontCategories(records).filter((category) => active.has(category.slug));
}

/**
 * The categories shoppers browse by: always GreenFarm's main categories, in order (with the store's own name, photo
 * and count where it has the category), then any other active category an admin added. Retired categories never
 * show, even while the store still lists them.
 * @param records the store's category list (GET /categories), or undefined while it loads.
 * Photo: the category's own image, else the default photo here, else the newest product's photo.
 */
export function storefrontCategories(records?: { slug: string; name: string; description?: string; image?: string; cover?: string; productCount?: number }[]): StorefrontCategory[] {
  const bySlug = new Map((records ?? []).map((record) => [record.slug, record]));
  const main = homeCategories.map((category) => {
    const record = bySlug.get(category.slug);
    return {
      slug: category.slug, name: record?.name || category.name, description: record?.description ?? "",
      photo: record?.image || category.image || record?.cover || "", productCount: record?.productCount ?? 0,
    };
  });
  const added = (records ?? []).filter((record) => !mainCategorySlugs.includes(record.slug) && retiredCategory(record.slug) === undefined)
    .map((record) => ({ slug: record.slug, name: record.name, description: record.description ?? "", photo: record.image || record.cover || "", productCount: record.productCount ?? 0 }));
  return [...main, ...added];
}
