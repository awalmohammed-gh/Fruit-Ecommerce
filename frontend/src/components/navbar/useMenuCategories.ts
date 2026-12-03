import { useLocation, useSearchParams } from "react-router-dom";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { categoryPhoto, inHomeOrder } from "../../utils/categoryPhotos";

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

/** The categories for the navbar menus: the home page's order and the same photo the home page shows. */
export function useMenuCategories(needed: boolean) {
  return useMenuCategoryResource(needed).categories;
}

export function useMenuCategoryResource(needed: boolean) {
  const { categories, data, error, loading, reload } = useStoreCategories(needed);
  const menuCategories = inHomeOrder(categories).map((category) => {
    const own = data?.categories.find((item) => item.slug === category.slug)?.image;
    return { ...category, photo: categoryPhoto({ slug: category.slug, image: own }) || category.image };
  });
  return { categories: menuCategories, error, loading, reload };
}
