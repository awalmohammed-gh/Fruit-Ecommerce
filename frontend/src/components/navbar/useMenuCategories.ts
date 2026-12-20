/**
 * Category hooks for the store's menus (CategoriesDropdown, CategoryAccordion, MobileMenu). Module: components/navbar.
 * useActiveCategory: the main category a page is showing, to highlight it.
 * useCategoryMenu: the main categories with what is inside each, and where in them the current page is.
 *
 * Data: GET /api/categories (active main categories) and GET /api/product-types (active subcategories and product types),
 * each fetched once per page load and shared, and only once a menu needs them. utils/categoryMenu.ts joins them.
 */
import { useMemo } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useProductTypes } from "../../hooks/useProductTypes";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { categoryMenu } from "../../utils/categoryMenu";
import { storefrontCategories } from "../../utils/categoryPhotos";

/** The category a page is showing (/category/:slug or /products?category=), for highlighting it in menus. */
export function useActiveCategory() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const path = pathname.replace(/\/+$/, "");
  const category = /^\/category\/([^/]+)$/i.exec(path)?.[1];
  if (category) {
    try { return decodeURIComponent(category); } catch { return category; }
  }
  return path.toLowerCase() === "/products" ? searchParams.get("category") : null;
}

/** @param needed false until a menu is about to open. Nothing is requested before. */
export function useCategoryMenu(needed: boolean) {
  const categories = useStoreCategories(needed), types = useProductTypes(needed);
  const slug = useActiveCategory();
  const [searchParams] = useSearchParams();
  const type = searchParams.get("type");
  // Waits for both, so the list doesn't change under the pointer. Without the types, the main categories stand alone.
  const loading = categories.loading || types.loading;
  const menu = useMemo(() => {
    if (loading || !categories.data) return [];
    // storefrontCategories also fills in main categories the store doesn't list; a menu only shows active ones.
    const active = new Set(categories.data.categories.map((category) => category.slug));
    return categoryMenu(storefrontCategories(categories.data.categories).filter((category) => active.has(category.slug)), types.catalogue);
  }, [loading, categories.data, types.catalogue]);
  const here = menu.find((category) => category.slug === slug) ?? null;
  const group = here?.groups.find((entry) => (type ? entry.items.some((item) => item.code === type) : entry.code === searchParams.get("subcategory")));
  return {
    menu, loading, error: categories.error, reload: categories.reload,
    /** Where the current page is, if it is in the menu: its main category, subcategory and product type. */
    here, activeSubcategory: group?.code, activeType: group && type ? type : undefined,
  };
}
