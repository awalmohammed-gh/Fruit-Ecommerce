/**
 * useSellingUnits: the selling units sellers can choose (bag, olonka, crate...), for product forms and stock lists.
 * Module: hooks. Public data from GET /api/selling-units, fetched once per page load and shared.
 * nameOf gives a unit's name for its code, including one that was switched off after a product started using it.
 * invalidateSellingUnits: fetch again after an administrator changed the list.
 */
import { sellingUnitsApi } from "../frontApisRoute/sellingUnits";
import { labelFromSlug } from "../frontApisRoute/categories";
import { useResource } from "./useResource";

let pending: ReturnType<typeof sellingUnitsApi.list> | null = null;
export const invalidateSellingUnits = () => { pending = null; };
const load = () => {
  pending ??= sellingUnitsApi.list().catch((error) => { pending = null; throw error; });
  return pending;
};

export function useSellingUnits() {
  const resource = useResource("selling-units", load);
  const units = resource.data?.units ?? null;
  return { units, error: resource.error, reload: resource.reload, nameOf: (code: string) => units?.find((unit) => unit.code === code)?.name ?? (code ? labelFromSlug(code) : "Not set") };
}
