/**
 * The page with all the advertising plans (/promote): the tabs, what a card says, and where its button leads for each
 * visitor. Pure functions and source checks; the server's part is in backend/tests/product-boosts.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { boostPlans, brandPlans, describe, kindOf, planLink, storeFor } from "../src/pages/promote/planRules.ts";
import { flyerLink } from "../src/utils/boostFlyer.ts";
import { PLACES } from "../src/utils/boostPlaces.ts";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const all = [{ id: "a", name: "A", text: "Only in A." }, { id: "b", name: "B", text: "Only in B." }, { id: "c", name: "C", text: "Only in C." }];
const store = (slug: string, status = "approved") => ({ slug, status });

test("the tab comes from the address, and anything unknown opens the first one", () => {
  assert.deepEqual(["store", "brand", "product", null, "", "BRAND", "x"].map(kindOf), ["store", "brand", "product", "product", "product", "product", "product"]);
});

test("a plan without a description says where it is shown", () => {
  assert.deepEqual([describe(["b"], all), describe(["a", "b"], all), describe(["a", "b", "c"], all)], ["Only in B.", "In 2 places at the same time.", "In every place at the same time."]);
});

test("both kinds of package become the same kind of plan, with the server's own prices, days and places", () => {
  const [own, old] = boostPlans("product", [{ _id: "1", name: "Week", days: 7, price: 40, description: "Good for new products", recommended: true, places: ["search"] }, { _id: "2", name: "Old", days: 3, price: 9 }], all);
  assert.deepEqual(own, { id: "1", name: "Week", days: 7, price: 40, places: ["search"], text: "Good for new products", recommended: true });
  assert.deepEqual([old!.places, old!.recommended], [["home", "category", "search"], false], "one from before places existed keeps the places it was sold with");
  const [brand] = brandPlans([{ key: "starter", name: "Starter", days: 7, price: null, places: ["category"], full: [] }], [{ id: "category", name: "Category pages", text: "Where people choose." }]);
  assert.deepEqual(brand, { id: "starter", name: "Starter", days: 7, price: null, places: ["category"], text: "Where people choose.", recommended: false });
});

test("Choose leads each visitor to their next step, with the plan already chosen", () => {
  const signedIn = (businesses?: { slug: string; status: string }[], slug?: string) => ({ signedIn: true, businesses, slug });
  assert.equal(planLink("brand", "premium", { signedIn: false, businesses: undefined }), "/promote-your-brand/start?package=premium");
  assert.equal(planLink("product", "p1", { signedIn: false, businesses: undefined }), "/sell/sign-in");
  assert.equal(planLink("product", "p1", signedIn([store("lake-farm")])), "/seller/lake-farm/boosts?plan=p1");
  assert.equal(planLink("store", "s1", signedIn([store("lake-farm")])), "/seller/lake-farm/boosts?type=store&plan=s1");
  assert.equal(planLink("store", "s1", signedIn([store("new", "pending"), store("lake-farm"), store("hill")], "hill")), "/seller/hill/boosts?type=store&plan=s1", "the store they chose");
  assert.equal(planLink("store", "s1", signedIn([store("lake-farm")], "someone-else")), "/seller/lake-farm/boosts?type=store&plan=s1", "never one that isn't theirs");
  assert.deepEqual([planLink("product", "p1", signedIn([])), planLink("product", "p1", signedIn([store("new", "pending")])), planLink("product", "p1", signedIn())], ["/sell", "/sell/status", "/seller"]);
});

test("the flyer's boost buttons open the plans with that store chosen; a running boost still opens the Boosts page", () => {
  const boosts = "/seller/hill/boosts";
  assert.equal(flyerLink({ kind: "product", to: "boost" }, "hill", boosts), "/promote?for=product&store=hill");
  assert.equal(flyerLink({ kind: "store", to: "boost" }, "hill", boosts), "/promote?for=store&store=hill");
  assert.deepEqual([flyerLink({ kind: "product", to: "view" }, "hill", boosts), flyerLink({ kind: "store", to: "view" }, "hill", boosts)], [boosts, `${boosts}?type=store`]);
  const mine = [store("new", "pending"), store("lake-farm"), store("hill")];
  assert.deepEqual([storeFor(mine, "hill")?.slug, storeFor(mine, "new")?.slug, storeFor(mine)?.slug, storeFor([], "hill")], ["hill", "lake-farm", "lake-farm", undefined]);
});

test("every place that is sold has a drawing, so a new one can't be forgotten", () => {
  const drawings = read("pages/promote/PlaceDrawing.tsx"), brands = read("frontApisRoute/brands.ts");
  const part = (from: string, to: string) => drawings.slice(drawings.indexOf(from), drawings.indexOf(to));
  const drawn = (text: string) => [...text.matchAll(/^ {4}"?([\w-]+)"?: \{ lit/gm)].map((match) => match[1]).sort();
  const from = brands.indexOf("export const BRAND_PLACES"), sold = [...brands.slice(from, brands.indexOf("];", from)).matchAll(/value: "([\w-]+)"/g)].map((match) => match[1]).sort();
  assert.deepEqual(drawn(part("  brand: {", "  product: {")), sold);
  assert.deepEqual(drawn(part("  product: {", "  store: {")), PLACES.product.map(({ place }) => place).sort());
  assert.deepEqual(drawn(part("  store: {", "const boxes")), PLACES.store.map(({ place }) => place).sort());
});

test("the two pages are joined both ways, and prices are only on the plans page", () => {
  const landing = read("pages/promoteBrand/BrandLanding.tsx");
  assert.match(landing, /const PLANS = "\/promote\?for=brand"/);
  assert.doesNotMatch(landing, /cedis|brandsApi/);
  assert.match(read("pages/promote/Plans.tsx"), /to="\/promote-your-brand"/);
  assert.match(read("pages/sellerCenter/SellerWelcome.tsx"), /to="\/promote"/);
  assert.match(read("App.tsx"), /path="\/promote" element=\{<Plans \/>\}/);
  assert.match(read("pages/sellerCenter/SellerSignIn.tsx"), /sell\|seller\|promote/, "signing in comes back to the plans");
  assert.match(read("pages/seller/SellerBoosts.tsx"), /query\.get\("plan"\)/);
});
