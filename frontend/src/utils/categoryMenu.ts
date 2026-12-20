/**
 * What the category menus show: GreenFarm's main categories, and what is inside each. Module: utils. Pure, no React and
 * no requests. Used by components/navbar (useMenuCategories.ts, CategoriesDropdown, CategoryAccordion). No category name
 * is written here.
 *
 * Three levels, all from the database: a main category (Grains, Cereals & Legumes), its subcategories (Rice & Grains) and
 * the products in those (Rice, Maize). A main category with only one subcategory shows that one's products directly.
 */
import type { StorefrontCategory } from "./categoryPhotos.ts";
import type { ProductCatalogue } from "./productTypes.ts";

export interface MenuLink { code: string; name: string; path: string }
export interface MenuGroup extends MenuLink { items: MenuLink[] }
export interface MenuCategory {
  slug: string; name: string; photo: string; path: string;
  /** The subcategories; a menu only names them when there are several. */
  groups: MenuGroup[];
}

/** The catalogue page of a main category, or of one subcategory or product type in it. */
export function shelfPath(slug: string, shelf?: { subcategory?: string; type?: string }) {
  const query = new URLSearchParams(shelf).toString();
  return `/category/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`;
}

/** The type that takes whatever a subcategory's list doesn't name (backend config/productTypes.ts otherTypeCode). For sellers only. */
const isOther = (type: { code: string; subcategory: string }) => type.code === `${type.subcategory}-other`;

/**
 * The menu's categories, in order.
 * @param categories the active main categories, in storefront order.
 * @param catalogue the active subcategories and types, or null when they couldn't be loaded: then the main categories
 *   stand alone, so the menu still works.
 */
export function categoryMenu(categories: readonly StorefrontCategory[], catalogue: ProductCatalogue | null): MenuCategory[] {
  return categories.map(({ slug, name, photo }) => ({
    slug, name, photo, path: shelfPath(slug),
    groups: (catalogue?.subcategories ?? []).filter((entry) => entry.category === slug).map((entry) => ({
      code: entry.code, name: entry.name, path: shelfPath(slug, { subcategory: entry.code }),
      items: catalogue!.types.filter((type) => type.subcategory === entry.code && !isOther(type))
        .map((type) => ({ code: type.code, name: type.name, path: shelfPath(slug, { type: type.code }) })),
    })),
  }));
}
