/**
 * useCategories: category names for the admin's filters, forms and table cells (slugs without a record still get a
 * readable label). Staff who look after products get every category (categoriesApi.manage); others, such as marketing
 * staff choosing where a banner leads, get the ones shoppers see (categoriesApi.list), because the server refuses them
 * the full list. discountPreview mirrors the server's discount calculation so a form can
 * preview it; the server's value is what gets saved. Module: pages/admin/lib.
 */
import { useMemo } from "react";
import { categoriesApi, labelFromSlug } from "../../../frontApisRoute/categories";
import { adminCan } from "../../../frontApisRoute/auth";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { useResource } from "../../../hooks/useResource";

// Category names for filters, forms and table cells. Slugs without a record still get a readable label.
export function useCategories() {
  const { admin } = useAdminAuth();
  const every = adminCan(admin, "categories:manage", "catalog:read", "catalog:write");
  const resource = useResource(every ? "categories" : "public-categories", () => (every ? categoriesApi.manage() : categoriesApi.list()));
  const { data } = resource;
  const names = useMemo(() => {
    const map = new Map<string, string>();
    data?.categories.forEach((category) => map.set(category.slug, category.name));
    return map;
  }, [data]);
  const options = useMemo(() => [
    ...(data?.categories.map((category) => ({ value: category.slug, label: category.name })) ?? []),
    ...(data?.unlisted.map((category) => ({ value: category.slug, label: `${labelFromSlug(category.slug)} (no category record)` })) ?? []),
  ], [data]);
  return { ...resource, options, nameOf: (slug: string) => names.get(slug) ?? labelFromSlug(slug) };
}

// Mirrors the server's calculation so forms can preview it; the server's value is what gets saved.
export function discountPreview(price: number, originalPrice: number) {
  if (!(originalPrice > price) || !Number.isFinite(price)) return 0;
  return Math.round(((originalPrice - price) / originalPrice) * 100);
}
