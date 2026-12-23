/**
 * Counting how often paid boosts are seen and opened, and the words sellers read about it. Module: promotions; pure
 * (tests/boost-counts.test.ts). hooks/useBoostCount.ts does the counting; BOOSTS_V2.md, step 5 part B.
 * - Once for each time a page is opened: every page view loads its own list, so the loaded object marks the visit.
 *   Opening always counts as seen too, so openings can't pass views.
 * - Several go in one request: a moment after the first one is seen, or at once when something is opened or the page
 *   is left. A lost one is just lost: counting never shows an error or slows the page.
 * - What belongs to a store the signed-in visitor works for isn't sent, so sellers don't raise their own numbers. It is
 *   asked when sending: the answer to "which stores are yours" may come after the page.
 */
import type { BoostKind, BoostPlace, BoostResults } from "../frontApisRoute/boosts";

/** What shoppers saw: a sponsored product (its ID) or store (its slug). The server finds which boost that is. */
export type BoostShown = { place: BoostPlace } & ({ product: string } | { store: string });
export type BoostItem = BoostShown & { what: "seen" | "opened" };
/** The server takes at most this many in one request. */
const MOST = 40;

/** @param send makes the request; later runs a function a moment from now (once for each group); own: is this seller the visitor's own. */
export function boostCounter(send: (items: BoostItem[]) => void, later: (run: () => void) => void, own: (seller: string) => boolean = () => false) {
  const counted = { seen: new WeakSet<object>(), opened: new WeakSet<object>() };
  let waiting: { item: BoostItem; seller?: string }[] = [], planned = false;
  const flush = () => {
    const items = waiting.filter(({ seller }) => !seller || !own(seller)).map(({ item }) => item);
    waiting = [];
    for (let at = 0; at < items.length; at += MOST) send(items.slice(at, at + MOST));
  };
  /** visit: the object loaded for this page view. seller: the slug of the store it belongs to. */
  const count = (visit: object, shown: BoostShown, what: BoostItem["what"], seller?: string) => {
    if (what === "opened") count(visit, shown, "seen", seller);
    if (counted[what].has(visit)) return;
    counted[what].add(visit);
    waiting.push({ item: { ...shown, what }, ...(seller && { seller }) });
    if (what === "opened") flush(); // the page is about to change
    else if (!planned) { planned = true; later(() => { planned = false; flush(); }); }
  };
  return { count, flush };
}

const PLACE_NAMES: Record<BoostPlace, string> = { home: "Home page", category: "Category pages", search: "Searches", detail: "Product pages", vendors: "Vendors page", vendorsearch: "Vendor searches", suggest: "Search box" };
const format = new Intl.NumberFormat("en-GH");
export const number = (value: number) => format.format(value);
/** "1,204 seen, 31 opened" */
export const seenAndOpened = ({ views, clicks }: { views: number; clicks: number }) => `${number(views)} seen, ${number(clicks)} opened`;
/** The results of a boost place by place, for a seller to compare; only places where it was seen. */
export const byPlace = (results: BoostResults) => results.places.map((entry) => ({ name: PLACE_NAMES[entry.place], text: seenAndOpened(entry) }));
/** What "opened" means for each kind, in the hint beside the numbers. */
export const OPENED: Record<BoostKind, string> = { product: "went to the product's page", store: "went to your store or one of its products" };
