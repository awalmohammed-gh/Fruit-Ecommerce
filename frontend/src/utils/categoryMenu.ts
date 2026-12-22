/**
 * What the category menus show: GreenFarm's main categories, and what is inside each. Module: utils. Pure, no React and
 * no requests. Used by components/navbar (useMenuCategories.ts, CategoryNav, CategoryAccordion). No category name
 * is written here.
 *
 * Three levels, all from the database: a main category (Grains, Cereals & Legumes), its subcategories (Rice & Grains) and
 * the products in those (Rice, Maize). A main category with only one subcategory shows that one's products directly.
 */
import type { StorefrontCategory } from "./categoryPhotos.ts";
import type { ProductCatalogue } from "./productTypes.ts";

export interface MenuLink { code: string; name: string; path: string }
/** A subcategory. `count` is how many products its page lists; null when that isn't known. */
export interface MenuGroup extends MenuLink { count: number | null; items: MenuLink[] }
export interface MenuCategory {
  slug: string; name: string; photo: string; path: string; count: number;
  /** The subcategories; a menu only names them when there are several. */
  groups: MenuGroup[];
}

/** The catalogue page of a main category, or of one subcategory or product type in it. */
export function shelfPath(slug: string, shelf?: { subcategory?: string; type?: string }) {
  const query = new URLSearchParams(shelf).toString();
  return `/category/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`;
}

/** The Categories page, opened on one main category. */
export const categoriesPath = (slug?: string | null) => (slug ? `/categories?show=${encodeURIComponent(slug)}` : "/categories");

/** What a list shows first: the types with products, each part in its own order. */
export const stockedFirst = (items: readonly MenuLink[], types: Readonly<Record<string, { count: number }>> | null): MenuLink[] =>
  types ? [...items.filter((item) => types[item.code]), ...items.filter((item) => !types[item.code])] : [...items];

/** "1 product", "4 products" */
export const productCount = (count: number) => `${count} ${count === 1 ? "product" : "products"}`;

/** The type that takes whatever a subcategory's list doesn't name (backend config/productTypes.ts otherTypeCode). For sellers only. */
const isOther = (type: { code: string; subcategory: string }) => type.code === `${type.subcategory}-other`;

/**
 * The menu's categories, in order.
 * @param categories the active main categories, in storefront order.
 * @param catalogue the active subcategories and types, or null when they couldn't be loaded: then the main categories
 *   stand alone, so the menu still works.
 * @param summary each subcategory's product count, or null when they couldn't be loaded.
 */
export function categoryMenu(categories: readonly StorefrontCategory[], catalogue: ProductCatalogue | null, summary: Record<string, { count: number }> | null = null): MenuCategory[] {
  return categories.map(({ slug, name, photo, productCount: count }) => ({
    slug, name, photo, count, path: shelfPath(slug),
    groups: (catalogue?.subcategories ?? []).filter((entry) => entry.category === slug).map((entry) => ({
      code: entry.code, name: entry.name, path: shelfPath(slug, { subcategory: entry.code }), count: summary?.[entry.code]?.count ?? null,
      items: catalogue!.types.filter((type) => type.subcategory === entry.code && !isOther(type))
        .map((type) => ({ code: type.code, name: type.name, path: shelfPath(slug, { type: type.code }) })),
    })),
  }));
}
