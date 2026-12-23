/**
 * What the rule editor works on: the default rule, a category, a product or one size. Module: admin, finance.
 * The server saves a rule whole, so changing one size sends the product and its other sizes back as they are. When a
 * change is already planned, those come from the planned rule: otherwise saving one size would undo another's plan.
 */
import type { CategoryRate, PlaceRule, ProductRate, Rate, Rates, RuleInput } from "../../../../frontApisRoute/finance";
import type { RatePlace } from "../../../../utils/commissionRanges";
import { money } from "../../lib/format";
import { hasRule } from "./ruleText";

export interface RuleTarget {
  title: string; description: string; path: string;
  /** The place being edited, and the percentage saved with it: version, planned change and history. */
  from: RatePlace["from"]; saved: Rate;
  /** What the place says today, and in the planned change when there is one. */
  now: PlaceRule; planned: PlaceRule | null;
  /** The more general places, asked when this one says nothing about a price. */
  general: RatePlace[];
  /** The whole rule to save when the place says this. */
  input: (place: PlaceRule) => RuleInput;
  /** Everything asked for each size the rule reaches, today and with a rule: to see whether sellers would pay more. */
  chains: { now: RatePlace[][]; after: (rule: RuleInput) => RatePlace[][] };
}

const only = ({ rate, bands }: { rate?: number | null; bands?: PlaceRule["bands"] | null }): PlaceRule => ({ rate: rate ?? null, bands: bands ?? [] });
const normalPlace = (rates: Rates): RatePlace => ({ from: "normal", ...only(rates.normal) });

export function normalTarget({ normal }: Rates): RuleTarget {
  return {
    title: "Default rule", description: "For every seller's product without a more exact rule.", path: "normal", from: "normal", saved: normal, now: only(normal), planned: normal.next && only(normal.next), general: [],
    input: (place) => place, chains: { now: [[{ from: "normal", ...only(normal) }]], after: (rule) => [[{ from: "normal", ...only(rule) }]] },
  };
}

export function categoryTarget(rates: Rates, category: CategoryRate): RuleTarget {
  const general = [normalPlace(rates)];
  return {
    title: category.name, description: "For every seller's product in this category without its own rule.", path: `category/${category.slug}`, from: "category", saved: category, now: only(category), planned: category.next && only(category.next), general,
    input: (place) => place, chains: { now: [[{ from: "category", ...only(category) }, ...general]], after: (rule) => [[{ from: "category", ...only(rule) }, ...general]] },
  };
}

type Size = ProductRate["sizes"][number];
/** A product, or one of its sizes when `size` is given. */
export function productTarget(rates: Rates, product: ProductRate, size?: Size): RuleTarget {
  const category = rates.categories.find((entry) => entry.slug === product.category);
  const wider: RatePlace[] = [...(category ? [{ from: "category" as const, ...only(category) }] : []), normalPlace(rates)];
  const today: RuleInput = { ...only(product), sizes: product.sizes.map((entry) => ({ variant: entry._id, ...only({ rate: entry.own, bands: entry.bands }) })).filter(hasRule) };
  const next = product.next;
  // A size the product no longer has would be refused by the server.
  const base: RuleInput = !next ? today : { ...only(next), sizes: next.sizes.filter((entry) => product.sizes.some((one) => one._id === entry.variant)).map((entry) => ({ variant: entry.variant, ...only(entry) })) };
  const ofSize = (rule: RuleInput, id: string) => only(rule.sizes?.find((entry) => entry.variant === id) ?? {});
  const chains = (rule: RuleInput): RatePlace[][] => product.sizes.map((entry) => [{ from: "size", ...ofSize(rule, entry._id) }, { from: "product", ...only(rule) }, ...wider]);
  const shared = { path: `product/${product._id}`, saved: product, chains: { now: chains(today), after: chains } };
  if (!size) return {
    ...shared, title: product.name, description: `Sold by ${product.seller}. For every size without its own rule.`, from: "product", now: only(today), planned: next && only(base), general: wider,
    input: (place) => ({ ...place, sizes: base.sizes ?? [] }),
  };
  return {
    ...shared, title: `${product.name}, ${size.label}`, description: `Sold by ${product.seller} at ${money(size.price)}. For this size only.`, from: "size", now: ofSize(today, size._id), planned: next && ofSize(base, size._id), general: [{ from: "product", ...only(base) }, ...wider],
    input: (place) => ({ ...only(base), sizes: [...(base.sizes ?? []).filter((entry) => entry.variant !== size._id), ...(hasRule(place) ? [{ variant: size._id, ...place }] : [])] }),
  };
}
