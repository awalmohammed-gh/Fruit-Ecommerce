/**
 * useProductTypes: the active subcategories and product types, for the product forms, the category menus and the catalogue
 * page. useSubcategorySummary: how many products each subcategory has, for the category menus.
 * Both take false until they are needed. Module: hooks. Public data from GET /api/product-types and /summary, each
 * fetched once per page load and shared, so moving through a menu makes no requests.
 * invalidateProductTypes: fetch again after an administrator changed the list.
 */
import { productTypesApi } from "../frontApisRoute/productTypes";
import { useResource } from "./useResource";

/** Keeps the answer for everyone who asks; a failure is forgotten, so the next ask tries again. */
function once<T>(request: () => Promise<T>) {
  let pending: Promise<T> | null = null;
  return {
    load: () => { pending ??= request().catch((error) => { pending = null; throw error; }); return pending; },
    forget: () => { pending = null; },
  };
}
const list = once(productTypesApi.list), summary = once(productTypesApi.summary);
export const invalidateProductTypes = () => { list.forget(); summary.forget(); };

export function useProductTypes(needed = true) {
  const { data, error, loading, reload } = useResource(needed ? "product-types" : null, list.load);
  return { catalogue: data ?? null, error, loading, reload };
}

export function useSubcategorySummary(needed = true) {
  const { data, loading } = useResource(needed ? "subcategory-summary" : null, summary.load);
  return { summary: data?.subcategories ?? null, types: data?.types ?? null, loading };
}
