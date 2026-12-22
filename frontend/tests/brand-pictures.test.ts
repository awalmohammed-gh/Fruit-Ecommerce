import assert from "node:assert/strict";
import { test } from "node:test";
import { forPlace, nextTurn, pictureSet, pictureUrl, stillUrl } from "../src/utils/brandPictures.ts";
import type { BrandPicture, BrandPlace } from "../src/frontApisRoute/brands.ts";

const advert = (id: string, places: BrandPlace[], category = ""): BrandPicture => ({ id, brand: id, places, category, wideImage: "", phoneImage: "", alt: "", link: "/" });
const all = [advert("a", ["home-row"]), advert("b", ["home-row", "category"], "oils"), advert("c", ["home-row", "category"]), advert("d", ["home-banner"])];

test("each place gets its own adverts; a category page its own and those for every category", () => {
  const ids = (place: BrandPlace, category?: string) => forPlace(all, place, category).map(({ id }) => id).join("");
  assert.deepEqual([ids("home-banner"), ids("home-row"), ids("category", "oils"), ids("category", "rice")], ["d", "abc", "bc", "c"]);
});

test("adverts take turns with equal shares, from any starting point", () => {
  const seen = Array.from({ length: 9 }, () => nextTurn(all, "home-row", "", () => 0.5)!.id).join("");
  assert.equal(seen, "bcabcabca");
  assert.equal(nextTurn(all, "category", "rice", () => 0.99)!.id, "c");
  assert.equal(nextTurn([], "home-row"), null);
  assert.ok(nextTurn([all[0]!], "home-row"), "an advert that ended leaves the turns in order");
});

test("copies keep a moving picture moving, and the still one is its first frame", () => {
  const url = "https://res.cloudinary.com/demo/image/upload/v1/greenfarm/x.webp";
  assert.equal(pictureUrl(url, 640), "https://res.cloudinary.com/demo/image/upload/f_webp,fl_animated,q_auto,c_limit,w_640/v1/greenfarm/x.webp");
  assert.equal(stillUrl(url, 160), "https://res.cloudinary.com/demo/image/upload/f_webp,q_auto,c_limit,w_160,pg_1/v1/greenfarm/x.webp");
  assert.ok(!pictureSet(url, false).includes("f_auto") && pictureSet(url, false).endsWith(" 1600w"));
  assert.equal(pictureUrl("/content/x.jpg", 640), "/content/x.jpg");
});
