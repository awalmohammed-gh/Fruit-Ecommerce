/**
 * Category hooks for the header menus. Module: components/navbar.
 * useActiveCategory: the category a page is showing (/category/:slug or /products?category=), to highlight it.
 * useMenuCategories / useMenuCategoryResource: the storefront's main categories with the home page's photos, loaded
 * only once a menu needs them (useStoreCategories).
 */
import { useLocation, useSearchParams } from "react-router-dom";
import { useStoreCategories } from "../../hooks/useStoreCategories";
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

/** The categories for the navbar menus: GreenFarm's main categories first, with the photo the home page shows. */
export function useMenuCategories(needed: boolean) {
  return useMenuCategoryResource(needed).categories;
}

export function useMenuCategoryResource(needed: boolean) {
  const { data, error, loading, reload } = useStoreCategories(needed);
  // Before the list loads (or if it fails) the menus show nothing rather than placeholders.
  return { categories: data ? storefrontCategories(data.categories) : [], error, loading, reload };
}
