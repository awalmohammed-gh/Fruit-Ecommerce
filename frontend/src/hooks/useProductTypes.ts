/**
 * useProductTypes: the active subcategories and product types, for the product forms, the category menus and the catalogue
 * page. Pass false until they are needed.
 * Module: hooks. Public data from GET /api/product-types, fetched once per page load and shared.
 * invalidateProductTypes: fetch again after an administrator changed the list.
 */
import { productTypesApi } from "../frontApisRoute/productTypes";
import { useResource } from "./useResource";

let pending: ReturnType<typeof productTypesApi.list> | null = null;
export const invalidateProductTypes = () => { pending = null; };
const load = () => {
  pending ??= productTypesApi.list().catch((error) => { pending = null; throw error; });
  return pending;
};

export function useProductTypes(needed = true) {
  const { data, error, loading, reload } = useResource(needed ? "product-types" : null, load);
  return { catalogue: data ?? null, error, loading, reload };
}
