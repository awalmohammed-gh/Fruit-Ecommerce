/**
 * Where a boost can be shown, and which places a package or a boost includes (2026-12-23). Module: promotions
 * (BOOSTS_V2.md). Used by the models, services/boosts.ts (packages, buying, showing) and services/boostCounts.ts.
 *
 * The Super Admin chooses the places of each package. A boost keeps a copy, so a later change is only for new boosts.
 * A place belongs here only once shoppers can really see boosts in it. The words for each are in the store's code:
 * frontend/src/utils/boostPlaces.ts.
 */
export const BOOST_PLACES = ['home', 'category', 'search', 'detail', 'vendors', 'vendorsearch', 'suggest'] as const;
export type BoostPlace = typeof BOOST_PLACES[number];
type Kind = 'product' | 'store';

/** The places each kind of boost can have. */
export const KIND_PLACES: Record<Kind, readonly BoostPlace[]> = {
  product: ['home', 'category', 'search', 'detail', 'suggest'],
  store: ['home', 'vendors', 'vendorsearch', 'suggest'],
};
/**
 * What packages and boosts saved before places existed include: everywhere they were shown and sold for on 2026-12-23.
 * Never add a new place here: those sellers didn't buy it.
 */
const FIRST_PLACES: Record<Kind, readonly BoostPlace[]> = { product: ['home', 'category', 'search'], store: ['home', 'vendors'] };

/** The places of a package or boost, always in the same order. saved: its own list; missing or empty: from before places. */
export function placesOf(kind: Kind, saved?: readonly string[] | null): BoostPlace[] {
  return saved?.length ? KIND_PLACES[kind].filter((place) => saved.includes(place)) : [...FIRST_PLACES[kind]];
}

/** The database condition for boosts that include this place. */
export const inPlace = (kind: Kind, place: BoostPlace) => ({ 'package.places': FIRST_PLACES[kind].includes(place) ? { $in: [place, null] } : place });

/** The places in a sentence, for messages: "on the home page, in its category and in matching searches". */
export function placeWords(kind: Kind, places: readonly BoostPlace[]) {
  const words: Record<BoostPlace, string> = { home: 'on the home page', category: 'in its category', search: 'in matching searches', detail: 'on product pages', vendors: 'on the Vendors page', vendorsearch: 'in vendor searches', suggest: 'in the search box' };
  const names = placesOf(kind, places).map((place) => words[place]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
}
