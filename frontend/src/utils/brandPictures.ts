/**
 * What the store needs to show paid brand adverts. Module: brand advertising (BRAND_ADVERTISING.md). No requests here.
 * - forPlace: the running adverts for one place (on category pages: this category's and those for every category);
 * - nextTurn: adverts that share a place take turns. Each page view shows the next one, starting anywhere, so all get
 *   the same share without remembering anything about the shopper;
 * - pictureUrl / stillUrl: smaller copies from Cloudinary. The store's usual form (utils/links.ts, f_auto) fails for a
 *   moving WebP, which is how GIFs are kept, so these always ask for WebP. stillUrl is the first frame.
 */
import type { BrandPicture, BrandPlace } from "../frontApisRoute/brands";

export const forPlace = (pictures: BrandPicture[], place: BrandPlace, category = "") =>
  pictures.filter((picture) => picture.places.includes(place) && (place !== "category" || !picture.category || picture.category === category));

const turns = new Map<string, number>();
export function nextTurn(pictures: BrandPicture[], place: BrandPlace, category = "", random = Math.random): BrandPicture | null {
  const running = forPlace(pictures, place, category);
  if (!running.length) return null;
  const key = `${place}:${category}`, turn = turns.get(key) ?? Math.floor(random() * running.length);
  turns.set(key, turn + 1);
  return running[turn % running.length]!;
}

const MARKER = "/image/upload/", WIDTHS = [480, 640, 960, 1280, 1600];
const changed = (url: string, how: string) => url.includes("res.cloudinary.com") ? url.replace(MARKER, `${MARKER}${how}/`) : url;
export const pictureUrl = (url: string, width: number) => changed(url, `f_webp,fl_animated,q_auto,c_limit,w_${width}`);
export const stillUrl = (url: string, width: number) => changed(url, `f_webp,q_auto,c_limit,w_${width},pg_1`);
/** The copies to choose from, for an <img>'s srcset. */
export const pictureSet = (url: string, still: boolean) => WIDTHS.map((width) => `${(still ? stillUrl : pictureUrl)(url, width)} ${width}w`).join(", ");

/** Someone who asked their device for less movement, or to save data, gets the first frame only. */
export const wantsStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  || !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
