/**
 * Category hooks for the store's menus (CategoryNav, CategoryAccordion, MobileMenu). Module: components/navbar.
 * useActiveCategory: the main category a page is showing, to highlight it.
 * useCategoryMenu: the main categories with what is inside each, and where in them the current page is.
 *
 * Data: GET /api/categories (active main categories, with counts), GET /api/product-types (active subcategories and
 * product types) and GET /api/product-types/summary (counts per subcategory). Each is fetched once per page load and
 * shared, and only once a menu needs it, so moving between categories makes no requests. utils/categoryMenu.ts joins them.
 */
import { useMemo } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useProductTypes, useSubcategorySummary } from "../../hooks/useProductTypes";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { categoryMenu } from "../../utils/categoryMenu";
import { activeCategories } from "../../utils/categoryPhotos";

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

/**
 * types: how many products each product type has, with a photo (the Categories page); null when that isn't known.
 * @param needed false until a menu is about to open. Nothing is requested before.
 */
export function useCategoryMenu(needed: boolean) {
  const categories = useStoreCategories(needed), types = useProductTypes(needed), counts = useSubcategorySummary(needed);
  const slug = useActiveCategory();
  const [searchParams] = useSearchParams();
  const type = searchParams.get("type");
  // Waits for all, so the list doesn't change under the pointer. If the types fail, the main categories stand alone; if
  // the subcategories' counts fail, they are left out.
  const loading = categories.loading || types.loading || counts.loading;
  const menu = useMemo(() => {
    if (loading || !categories.data) return [];
    return categoryMenu(activeCategories(categories.data.categories), types.catalogue, counts.summary);
  }, [loading, categories.data, types.catalogue, counts.summary]);
  const here = menu.find((category) => category.slug === slug) ?? null;
  const group = here?.groups.find((entry) => (type ? entry.items.some((item) => item.code === type) : entry.code === searchParams.get("subcategory")));
  return {
    menu, types: counts.types, loading, error: categories.error, reload: categories.reload,
    /** Where the current page is, if it is in the menu: its main category, subcategory and product type. */
    here, activeSubcategory: group?.code, activeType: group && type ? type : undefined,
  };
}
