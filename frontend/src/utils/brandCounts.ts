/**
 * Tells the server that a paid brand advert was seen or clicked, for the brand's daily totals. Module: brand advertising.
 * - Once for each time a page is opened: useBrandPicture gives every page view its own object, so the copies of a slide
 *   in the home banner's loop count as one. A click always counts as seen too, so clicks can't pass views.
 * - Nothing about the shopper is sent: no cookies, no sign-in, only which advert and where. A lost one is just lost;
 *   it never shows an error or slows the page.
 */
import type { ShownPicture } from "../frontApisRoute/brands";
import { apiBaseUrl } from "../pwa/connection";

export type Seen = "seen" | "opened";
const post = (id: string, what: Seen, place: string) => {
  void fetch(`${apiBaseUrl}/content/brand-pictures/${id}/${what}`, {
    // keepalive: a click may leave the page before this has gone.
    method: "POST", keepalive: true, credentials: "omit", headers: { "Content-Type": "application/json", "X-GreenFarm-Request": "true" }, body: JSON.stringify({ place }),
  }).catch(() => undefined);
};

const counted: Record<Seen, WeakSet<ShownPicture>> = { seen: new WeakSet(), opened: new WeakSet() };
export function countPicture(picture: ShownPicture, what: Seen, send = post) {
  if (what === "opened") countPicture(picture, "seen", send);
  if (counted[what].has(picture)) return;
  counted[what].add(picture);
  send(picture.id, what, picture.place);
}
