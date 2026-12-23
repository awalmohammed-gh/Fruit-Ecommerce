/**
 * What a boost package gives, and whether the seller can buy one now. Module: promotions; pure functions, used by
 * pages/seller/SellerBoosts.tsx and BoostPurchaseDialog.tsx (tests/boost-packages.test.ts).
 *
 * The benefits are written here, from the places the Super Admin chose for the package and what the server really does
 * (services/boosts.ts), and never typed by anyone, so a package can't promise a place it doesn't include.
 */
import type { BoostKind, BoostPackage, BoostPlace, SellerBoosts } from "../frontApisRoute/boosts";
import { placesOf } from "./boostPlaces.ts";

/** What one package covers. */
export const BOOST_COVERS: Record<BoostKind, string> = { product: "1 product", store: "Your whole store" };

const BENEFITS: Record<BoostKind, Partial<Record<BoostPlace, string>>> = {
  product: { home: "Sponsored Products on the home page", category: "Sponsored row in its category", search: "Sponsored row in searches that match it", detail: "On the pages of other products in its category", suggest: "Sponsored in the search box, before and while shoppers type" },
  store: { home: "Your own Official Store row on the home page", vendors: "Sponsored stores on the Vendors page", vendorsearch: "Sponsored in vendor searches that match your name", suggest: "Sponsored in the search box, before and while shoppers type" },
};
/** The lines with a tick on a package card: its places (pack.places), then what is true of every boost of this kind. */
export function packageBenefits(kind: BoostKind, places?: readonly BoostPlace[]): string[] {
  const included = placesOf(kind, places).flatMap((place) => BENEFITS[kind][place] ?? []);
  return kind === "store" ? [...included, "Shows your name, logo and products in stock", "Takes turns with other paid stores"] : [...included, "Shows your photo, price and Add to Cart", "Takes turns with other paid products"];
}

/** Whether this plan can't be bought only because it includes a home page row that GreenFarm hides now. */
export const homeHidden = (data: Pick<SellerBoosts, "onHome">, kind: BoostKind, pack: Pick<BoostPackage, "places">) =>
  !data.onHome[kind] && placesOf(kind, pack.places).includes("home");

/** Boosts of products that are running or waiting for payment: these count towards the seller's limit. */
export const openProductBoosts = (data: Pick<SellerBoosts, "boosts">) =>
  data.boosts.filter((boost) => boost.kind === "product" && (boost.status === "active" || boost.status === "awaiting-payment")).length;

type Buying = Pick<SellerBoosts, "enabled" | "onHome" | "packages" | "storePackages" | "maxPerSeller" | "store" | "payWith" | "products" | "boosts">;
/**
 * Why the seller can't buy this kind now, in words for the page, or "" when they can. While the home page row is hidden,
 * plans without it can still be bought (homeHidden, for each plan). The server checks all of it again.
 * @param owner may pay for the business; ready: the business is open for orders.
 */
export function boostBlocked(data: Buying, kind: BoostKind, { owner, ready }: { owner: boolean; ready: boolean }): string {
  if (!data.enabled) return "GreenFarm isn't selling boosts right now. Boosts already running keep running until their last day.";
  const plans = kind === "store" ? data.storePackages : data.packages;
  if (plans.length && plans.every((pack) => homeHidden(data, kind, pack))) return `The ${kind === "store" ? "Official Store" : "Sponsored Products"} row isn't on the home page right now, so this boost isn't for sale.`;
  if (!owner) return "Only the owner of the business can pay for a boost. You can see the plans and boosts here.";
  if (!ready) return "Your business must be open for orders to buy a boost.";
  if (!data.payWith.momo && data.payWith.earnings === null) return "No way to pay is open yet. Ask GreenFarm.";
  if (kind === "store") {
    if (data.store.advertised) return "Your store already has a boost running or waiting for payment. You can buy another when it is over.";
    return data.store.hasProducts ? "" : "Your store needs at least one live product in stock first.";
  }
  const open = openProductBoosts(data);
  if (open >= data.maxPerSeller) return `You have ${open} of ${data.maxPerSeller} product boosts running or waiting. You can buy another when one is over.`;
  if (!data.products.length) return "You need a live product in stock first.";
  return data.products.some((product) => !product.boosted) ? "" : "All your products in stock already have a boost.";
}

/** The last day if the payment arrives now. The real one is set by the server when the payment arrives. */
export const expectedEnd = (days: number, from = new Date()) => new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
