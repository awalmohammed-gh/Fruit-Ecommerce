// The storefront's main categories, in the order the home page shows them, with a photo for any category
// that doesn't have its own yet. Shared by the round category tiles and the aisle shelves.
export const homeCategories = [
  { slug: "fruits-vegetables", name: "Fruits & Vegetables", image: "/content/category-fruits-vegetables.jpg" },
  { slug: "dairy-eggs", name: "Dairy & Eggs", image: "/content/category-dairy-eggs.jpg" },
  { slug: "meat-seafood", name: "Meat & Seafood", image: "/content/category-meat-seafood.jpg" },
  { slug: "bakery", name: "Bakery", image: "/content/category-bakery.jpg" },
  { slug: "pantry-staples", name: "Pantry Staples", image: "/content/category-pantry-staples.jpg" },
  { slug: "personal-care", name: "Personal Care", image: "/content/category-personal-care.jpg" },
  // Older stores call it "snacks-drinks".
  { slug: "snacks", name: "Snacks & Drinks", image: "/content/category-snacks.jpg", alias: "snacks-drinks" },
];

const matching = (slug: string) => homeCategories.findIndex((item) => item.slug === slug || item.alias === slug);

/** The category's own image, or the home page's photo for it, or "" when there's neither. */
export const categoryPhoto = (category: { slug: string; image?: string }) =>
  category.image || homeCategories[matching(category.slug)]?.image || "";

/** Sorts categories into the home page's order; any others follow in their original order. */
export function inHomeOrder<T extends { slug: string }>(categories: T[]) {
  const rank = (slug: string) => { const index = matching(slug); return index === -1 ? homeCategories.length : index; };
  return [...categories].sort((a, b) => rank(a.slug) - rank(b.slug));
}
