/**
 * useBrandPicture: the paid advert whose turn it is in one place, or null while loading, when none is running and when
 * the list can't load (adverts are extra: the page never waits for them or shows an error). Module: hooks.
 * All places share one request; a list older than two minutes is asked for again. The advert stays the same while the
 * page is open, so nothing changes under a shopper's finger.
 */
import { brandsApi, type BrandPicture, type BrandPlace, type ShownPicture } from "../frontApisRoute/brands";
import { nextTurn } from "../utils/brandPictures";
import { useResource } from "./useResource";

const FRESH_MS = 120_000;
let list: { at: number; pictures: Promise<BrandPicture[]> } | null = null;
function running() {
  if (!list || Date.now() - list.at > FRESH_MS) list = { at: Date.now(), pictures: brandsApi.pictures().then(({ pictures }) => pictures, () => { list = null; return []; }) };
  return list.pictures;
}

export function useBrandPicture(place: BrandPlace, category = "", wanted = true) {
  const key = wanted ? `brand-picture:${place}:${category}` : null;
  return useResource(key, async () => {
    const picture = nextTurn(await running(), place, category);
    return { picture: picture && ({ ...picture, place } satisfies ShownPicture) };
  }, key).data?.picture ?? null;
}
