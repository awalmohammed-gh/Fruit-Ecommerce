import { useLocation, useSearchParams } from "react-router-dom";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { categoryPhoto, inHomeOrder } from "../../utils/categoryPhotos";

/** The category a page is showing (/category/:slug or /products?category=), for highlighting it in menus. */
export function useActiveCategory() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  return pathname.startsWith("/category/") ? decodeURIComponent(pathname.slice("/category/".length))
    : pathname === "/products" ? searchParams.get("category") : null;
}

/** The categories for the navbar menus: the home page's order and the same photo the home page shows. */
export function useMenuCategories(needed: boolean) {
  const { categories, data } = useStoreCategories(needed);
  return inHomeOrder(categories).map((category) => {
    const own = data?.categories.find((item) => item.slug === category.slug)?.image;
    return { ...category, photo: categoryPhoto({ slug: category.slug, image: own }) || category.image };
  });
}
