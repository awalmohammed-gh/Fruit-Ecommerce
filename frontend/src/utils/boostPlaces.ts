/**
 * Where a boost can be shown, in words for the Super Admin and for sellers. Module: promotions; pure functions
 * (tests/boost-places.test.ts). Used by pages/admin/BoostPlacePicker.tsx, the seller's Boosts page and boostPackages.ts.
 *
 * The same places as the server's (backend/config/boostPlaces.ts), which checks and applies them. The words say what the
 * server really does (services/boosts.ts), so add a place here only once shoppers can see boosts in it.
 */
import type { BoostKind, BoostPlace } from "../frontApisRoute/boosts";

export interface PlaceInfo {
  place: BoostPlace;
  name: string;
  /** Where on the page, how many at a time, and the rule: what the Super Admin reads before choosing it. */
  where: string; most: string; rule: string;
  /** Inside a sentence: "in its category". */
  words: string;
}

export const PLACES: Record<BoostKind, readonly PlaceInfo[]> = {
  product: [
    { place: "home", name: "Home page", where: "In the Sponsored Products row", most: "As many as your home page rows show", rule: "Every boosted product in stock takes turns", words: "on the home page" },
    { place: "category", name: "Category pages", where: "In a Sponsored row above the products", most: "Up to 4 at a time", rule: "Only on the page of the product's own category", words: "in its category" },
    { place: "search", name: "Search results", where: "In a Sponsored row above the results", most: "Up to 2 at a time", rule: "Only when the product matches the search", words: "in matching searches" },
    { place: "detail", name: "Product pages", where: "In \"You may also like\" on the pages of other products", most: "One at a time", rule: "Only beside products of the same category", words: "on product pages" },
    { place: "suggest", name: "Search box", where: "In the list under the search box, on every page of the shop", most: "Up to 4 before typing, 2 while typing", rule: "While typing, only when its name matches or sounds like the text; one seller gets at most half while others have boosts too", words: "in the search box" },
  ],
  store: [
    { place: "home", name: "Home page", where: "In its own Official Store row, with its products", most: "One store at a time", rule: "Boosted stores with products in stock take turns", words: "on the home page" },
    { place: "vendors", name: "Vendors page", where: "In Sponsored stores, above the list", most: "Up to 3 at a time", rule: "Boosted stores with products in stock take turns", words: "on the Vendors page" },
    { place: "vendorsearch", name: "Vendor searches", where: "In Sponsored stores above the results of a search on the Vendors page", most: "Up to 2 at a time", rule: "Only when the store's name matches the search", words: "in vendor searches" },
    { place: "suggest", name: "Search box", where: "In the list under the search box, on every page of the shop", most: "Up to 4 before typing, 2 while typing", rule: "While typing, only when the store's name matches or sounds like the text; one seller gets at most half while others have boosts too", words: "in the search box" },
  ],
};

/** What packages and boosts from before places existed include. Never add a new place here: those sellers didn't buy it. */
const FIRST_PLACES: Record<BoostKind, readonly BoostPlace[]> = { product: ["home", "category", "search"], store: ["home", "vendors"] };

/** The places of a package or boost, always in the same order. saved: its own list, if it has one. */
export function placesOf(kind: BoostKind, saved?: readonly BoostPlace[] | null): BoostPlace[] {
  const chosen = saved?.length ? saved : FIRST_PLACES[kind];
  return PLACES[kind].map(({ place }) => place).filter((place) => chosen.includes(place));
}

const joined = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "");
/** "on the home page, in its category and in matching searches" */
export function placeWords(kind: BoostKind, places?: readonly BoostPlace[] | null): string {
  const included = placesOf(kind, places);
  return joined(PLACES[kind].filter(({ place }) => included.includes(place)).map(({ words }) => words));
}
/** The same, starting with a capital letter. */
export function placeLabel(kind: BoostKind, places?: readonly BoostPlace[] | null): string {
  const text = placeWords(kind, places);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
