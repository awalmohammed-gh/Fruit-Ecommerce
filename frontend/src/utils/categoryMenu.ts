/**
 * What the category menus show: the food categories shoppers choose from, and what is inside each. Module: utils. Pure,
 * no React and no requests. Used by components/navbar (useMenuCategories.ts, CategoriesDropdown, CategoryAccordion). No
 * category name is written here.
 *
 * The database has three levels: a main category (Grains, Cereals & Legumes), its subcategories (Rice & Grains) and the
 * products in those (Rice, Maize). The menu's categories are the subcategories, 24 unless an administrator changes them,
 * and what opens beside one is its products. The main category is shown as a small link where it has several.
 */
import type { StorefrontCategory } from "./categoryPhotos.ts";
import type { ProductCatalogue } from "./productTypes.ts";

export interface MenuLink { code: string; name: string; path: string }
export interface MenuCategory extends MenuLink {
  /** The main category's slug. */
  slug: string;
  /** Its picture, or "" for the icon. */
  photo: string;
  /** How many products its page lists; null when that isn't known. */
  count: number | null;
  /** The main category, when it has other subcategories too. */
  parent: { name: string; path: string } | null;
  items: MenuLink[];
}
/** What a catalogue page shows: /category/grains-cereals-legumes?subcategory=rice-grains or ?type=rice. */
export interface MenuPlace { slug: string | null; subcategory: string | null; type: string | null }

/** The catalogue page of a main category, or of one subcategory or product type in it. */
export function shelfPath(slug: string, shelf?: { subcategory?: string; type?: string }) {
  const query = new URLSearchParams(shelf).toString();
  return `/category/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`;
}

/** "1 product", "4 products" */
export const productCount = (count: number) => `${count} ${count === 1 ? "product" : "products"}`;

/** The type that takes whatever a subcategory's list doesn't name (backend config/productTypes.ts otherTypeCode). For sellers only. */
const isOther = (type: { code: string; subcategory: string }) => type.code === `${type.subcategory}-other`;

/**
 * The menu's categories, in order.
 * @param categories the active main categories, in storefront order.
 * @param catalogue the active subcategories and types, or null when they couldn't be loaded: then the main categories
 *   stand alone, so the menu still works.
 * @param summary each subcategory's product count and newest picture, or null when they couldn't be loaded.
 */
export function categoryMenu(categories: readonly StorefrontCategory[], catalogue: ProductCatalogue | null, summary: Record<string, { count: number; cover: string }> | null = null): MenuCategory[] {
  return categories.flatMap(({ slug, name, photo, productCount: total }): MenuCategory[] => {
    const inside = catalogue?.subcategories.filter((entry) => entry.category === slug) ?? [];
    const itemsOf = (subcategory: string) => catalogue!.types.filter((type) => type.subcategory === subcategory && !isOther(type))
      .map((type) => ({ code: type.code, name: type.name, path: shelfPath(slug, { type: type.code }) }));
    // One subcategory (Fresh Fruits in Fresh Fruits) is the whole main category, so it goes by that name, address and count.
    if (inside.length < 2) return [{ code: inside[0]?.code ?? slug, slug, name, photo, count: total, path: shelfPath(slug), parent: null, items: inside[0] ? itemsOf(inside[0].code) : [] }];
    return inside.map((entry) => ({
      code: entry.code, slug, name: entry.name, path: shelfPath(slug, { subcategory: entry.code }),
      // Its own newest product's picture tells it apart from the others in the main category.
      photo: summary?.[entry.code]?.cover || photo, count: summary?.[entry.code]?.count ?? null,
      parent: { name, path: shelfPath(slug) }, items: itemsOf(entry.code),
    }));
  });
}

/**
 * The menu category a page belongs to, to highlight it and open the menu there.
 * `exact` is false for a main category's own page with several subcategories: the menu opens at the first of them, but
 * none is the page itself.
 */
export function menuCategoryAt(menu: readonly MenuCategory[], { slug, subcategory, type }: MenuPlace) {
  if (!slug) return null;
  const inside = menu.filter((entry) => entry.slug === slug);
  const exact = type ? inside.find((entry) => entry.items.some((item) => item.code === type))
    : inside.find((entry) => (subcategory ? entry.code === subcategory : !entry.parent));
  const category = exact ?? inside[0];
  return category ? { category, exact: !!exact } : null;
}
