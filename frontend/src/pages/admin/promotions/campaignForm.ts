/**
 * The campaign form's data: what is being filled in, the empty form, a saved campaign as a form, and what the server is
 * sent. Module: pages/admin/promotions; pure (tests/promotion-page.test.ts). `picks` are the chosen products as they are
 * drawn; the server gets only their IDs and checks each one again.
 */
import type { CampaignDetail, CampaignInput, CampaignPick } from "../../../frontApisRoute/promotions";
import type { Product } from "../../../types";
import { campaignSlug } from "../../../utils/promotions.ts";

export interface CampaignForm extends Omit<CampaignInput, "products"> { picks: CampaignPick[] }
export type UpdateForm = (patch: Partial<CampaignForm>) => void;
/** Used until the server's own limits arrive with a saved campaign. */
export const DEFAULT_LIMITS: CampaignDetail["limits"] = { products: 24, shown: 48, days: 92, minDiscount: { min: 1, max: 90 } };
const WEEK_MS = 7 * 86_400_000;

/** @param saved the saved campaign; null gives a new one: everywhere, from this hour, for a week. */
export function formOf(saved: CampaignDetail | null, now = new Date()): CampaignForm {
  if (!saved) {
    const start = new Date(now);
    start.setMinutes(0, 0, 0);
    return {
      name: "", slug: "", note: "", placements: ["home", "deals"], headline: "", banner: "", startsAt: start.toISOString(), endsAt: new Date(start.getTime() + WEEK_MS).toISOString(),
      mode: "products", picks: [], category: "", minDiscount: 10,
    };
  }
  const { name, slug, note, placements, headline, banner, startsAt, endsAt, mode, products, category, minDiscount } = saved.campaign;
  return { name, slug, note, placements, headline, banner, startsAt, endsAt, mode, picks: products, category, minDiscount: minDiscount ?? 10 };
}

/** The whole form as the server takes it; an address left empty is made from the name. */
export function inputOf({ picks, ...form }: CampaignForm): CampaignInput {
  return { ...form, slug: form.slug.trim() || campaignSlug(form.name), products: picks.map((pick) => pick._id) };
}
export const sameForm = (a: CampaignForm, b: CampaignForm) => JSON.stringify(inputOf(a)) === JSON.stringify(inputOf(b));

/** A product from the shop's own list as a pick: it is live, on sale and in stock, or the list wouldn't have it. */
export const pickOf = (product: Product): CampaignPick => ({
  _id: product._id, name: product.name, slug: product.slug ?? "", image: product.image, price: product.price, originalPrice: product.originalPrice, discount: product.discount,
  seller: product.seller ? { name: product.seller.name, slug: product.seller.slug } : null, live: true, onSale: true, inStock: product.stock > 0,
});
/** Why shoppers don't see a pick in the campaign now; "" when they do. */
export const hiddenBecause = (pick: CampaignPick) => (!pick.live ? "Not in the store" : !pick.onSale ? "No discount now" : !pick.inStock ? "Sold out" : "");

/** The list with one entry moved a place up (-1) or down (1). */
export function moved<T>(list: T[], index: number, step: -1 | 1) {
  const next = [...list], [entry] = next.splice(index, 1);
  next.splice(index + step, 0, entry!);
  return next;
}
