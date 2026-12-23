/** Words for percentages and price ranges on the Commission Management page. Module: admin, finance. */
import type { CommissionRange, FoundRate, Rate, RateSource, Rule, Rates } from "../../../../frontApisRoute/finance";
import { percentText } from "../../../../utils/commission";
import { date, money, plural } from "../../lib/format";

export const cedis = (pesewas: number) => money(pesewas / 100);
/** "GH₵50.00 – GH₵149.99": both prices are in the range. Or "GH₵500.00 and above". */
export const rangeText = ({ from, below }: Omit<CommissionRange, "rate">) => (below == null ? `${cedis(from)} and above` : `${cedis(from)} – ${cedis(below - 1)}`);

export const PLACE: Record<RateSource, string> = { size: "Variant", product: "Product", category: "Category", normal: "Default", none: "None" };
/** Where a percentage comes from: "Category price range", or "Product percentage, set to 0%". */
export const sourceText = ({ from, band, rate }: FoundRate) =>
  (from === "none" ? "Not set anywhere" : `${PLACE[from]} ${band ? "price range" : "percentage"}${rate === 0 ? ", set to 0%" : ""}`);

interface Place { rate?: number | null; bands?: CommissionRange[] | null }
export const hasRule = ({ rate, bands }: Place) => rate != null || !!bands?.length;
/** How many categories have their own rule, today or planned: the server counts products and sizes the same way. */
export const categoryRules = (rates: Rates) => rates.categories.filter((category) => hasRule(category) || (category.next && hasRule(category.next))).length;
/** Every part of a place's rule, a line each: its ranges, then its one percentage. */
export function placeLines({ rate, bands }: Place) {
  const ranges = (bands ?? []).map((band) => `${rangeText(band)}: ${percentText(band.rate)}`);
  if (rate == null) return ranges.length ? ranges : ["Nothing of its own"];
  return [...ranges, ranges.length ? `Other prices: ${percentText(rate)}` : percentText(rate)];
}
/** A whole rule, sizes included. `sizeName` gives a size's label; a size that is gone has none. */
export const ruleLines = (rule: Rule, sizeName: (id: string) => string | undefined) =>
  [...placeLines(rule), ...rule.sizes.map((size) => `${sizeName(size.variant) ?? "A removed size"}: ${placeLines(size).join("; ")}`)];

/** "From 31 December: 6%, 3 price ranges" for a change sellers were told about. */
export function plannedText({ from, rate, bands, sizes }: NonNullable<Rate["next"]>) {
  const parts = [...(rate === null ? [] : [percentText(rate)]), ...(bands?.length ? [plural(bands.length, "price range")] : []), ...(sizes.length ? [`${plural(sizes.length, "size")} with their own`] : [])];
  return `From ${date(from)}: ${parts.join(", ") || "nothing of its own"}`;
}
