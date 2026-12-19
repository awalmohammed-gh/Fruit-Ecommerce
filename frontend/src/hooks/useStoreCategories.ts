/**
 * useStoreCategories: the storefront's active categories with their product counts and pictures, fetched once per page
 * load and shared by the header menus, home page and shop filters (public data). Module: hooks.
 * invalidateStoreCategories: fetch again after an admin change, skipping the CDN's shared copy.
 */
import { useEffect, useMemo } from "react";
import { categoriesApi, labelFromSlug } from "../frontApisRoute/categories";
import type { Category } from "../types";
import { useResource } from "./useResource";

// Shared by the navbar, home page and shop filters, so the list is fetched once per page load.
let pending: ReturnType<typeof categoriesApi.list> | null = null;
// Set after an admin change: the next request skips the CDN's shared copy, so the admin sees it at once.
let bypassCache = false;
export function invalidateStoreCategories() {
  pending = null;
  bypassCache = true;
  window.dispatchEvent(new Event("greenfarm:categories-changed"));
}
const loadCategories = () => {
  if (!pending) {
    const fresh = bypassCache;
    bypassCache = false;
    const request = categoriesApi.list(fresh).catch((error) => {
      if (pending === request) { pending = null; bypassCache ||= fresh; }
      throw error;
    });
    pending = request;
  }
  return pending;
};

export interface ShopCategory extends Category { productCount: number; description: string }

/**
 * Active category records, including ones with no products yet. Management-only repair data stays private.
 * Each has its own image, or a product photo as a fallback, or none.
 */
export function useStoreCategories(needed = true) {
  const resource = useResource(needed ? "store-categories" : null, loadCategories);
  const { reload } = resource;
  useEffect(() => {
    if (!needed) return;
    window.addEventListener("greenfarm:categories-changed", reload);
    return () => window.removeEventListener("greenfarm:categories-changed", reload);
  }, [needed, reload]);
  const categories = useMemo<ShopCategory[]>(() => {
    if (!resource.data) return [];
    const { categories: named } = resource.data;
    return [
      ...named.map((category) => ({ slug: category.slug, name: category.name, description: category.description, image: category.image || category.cover, productCount: category.productCount })),
    ];
  }, [resource.data]);
  return { ...resource, categories, nameOf: (slug: string) => categories.find((category) => category.slug === slug)?.name ?? labelFromSlug(slug) };
}
