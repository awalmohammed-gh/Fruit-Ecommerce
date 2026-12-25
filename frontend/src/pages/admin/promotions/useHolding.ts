/**
 * useHolding: the products a campaign form would show shoppers now, and how many sellers they come from. Module:
 * pages/admin/promotions. Picked products are in the form already; a category's are asked from the shop's own list
 * (productsApi.list, biggest discount first, at most 48: as many as a campaign's page shows). The server decides again when
 * the page is opened, so this is what to expect.
 */
import type { CampaignPick } from "../../../frontApisRoute/promotions";
import { productsApi } from "../../../frontApisRoute/products";
import { useResource } from "../../../hooks/useResource";
import { hiddenBecause, pickOf, type CampaignForm } from "./campaignForm";

export interface Holding { items: CampaignPick[]; sellers: number; loading: boolean; error: string | null; reload: () => void }

export function useHolding(form: CampaignForm, limit: number): Holding {
  const byCategory = form.mode === "category" && form.category !== "";
  const { data, loading, error, reload } = useResource(byCategory ? `campaign-category:${form.category}` : null,
    async () => (await productsApi.list({ category: form.category, onSale: true, stock: "in", sort: "discount", limit, view: "card" })).products.map(pickOf), form.category);
  const items = form.mode === "products" ? form.picks.filter((pick) => !hiddenBecause(pick)) : byCategory ? (data ?? []).filter((product) => product.discount >= form.minDiscount) : [];
  return { items, sellers: new Set(items.map((item) => item.seller?.slug)).size, loading: byCategory && loading, error, reload };
}
