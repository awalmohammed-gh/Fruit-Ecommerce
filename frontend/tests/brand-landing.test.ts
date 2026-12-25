/**
 * The page for brands and the home page's invitation: the tour of the places, the name in the example, what the form
 * already knows when it opens, and where the links lead. Pure functions and the source files; no browser.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { firstAnswers, problemsOf } from "../src/pages/promoteBrand/form.ts";
import { NAME_MAX, nextPlace, shownName, TOUR } from "../src/utils/brandTour.ts";
import { HOME_SECTIONS } from "../src/utils/homeSections.ts";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("the tour visits every place that is sold, then starts again", () => {
  const brands = read("frontApisRoute/brands.ts"), from = brands.indexOf("export const BRAND_PLACES"), sold = brands.slice(from, brands.indexOf("];", from));
  assert.deepEqual([...TOUR].sort(), [...sold.matchAll(/value: "([\w-]+)"/g)].map((match) => match[1]).sort());
  assert.equal(nextPlace(null), "home-banner", "before the start: the first place");
  assert.deepEqual(TOUR.map(nextPlace), ["home-row", "category", "home-banner"]);
});

test("the example always has a name, on one line", () => {
  assert.deepEqual([shownName(""), shownName("   ")], ["Your brand", "Your brand"]);
  assert.equal(shownName("  Golden \n  Oil "), "Golden Oil");
  assert.equal(shownName("x".repeat(80)).length, NAME_MAX);
});

test("the form opens with the package and the name chosen before, and ignores anything else in the address", () => {
  const known = firstAnswers("premium", "Golden Oil");
  assert.deepEqual([known.package, known.company], ["premium", "Golden Oil"]);
  assert.equal(firstAnswers("unsure", "").package, "unsure");
  for (const wrong of [null, "", "PREMIUM", "free", "<script>"]) assert.equal(firstAnswers(wrong, "").package, "", String(wrong));
  assert.ok(problemsOf(0, firstAnswers("free", ""), { wide: null, phone: null }, null).package, "it still has to be chosen");
});

test("the pages for brands are outside the store: their own layout, without the store's header", () => {
  const app = read("App.tsx"), own = app.slice(app.indexOf("<Route element={<BrandRequestLayout />}>"));
  const inside = own.slice(0, own.indexOf("</Route>"));
  for (const path of ["", "/start", "/pay", "/results"]) assert.ok(inside.includes(`path="/promote-your-brand${path}"`), path);
  assert.doesNotMatch(read("layout/BrandRequestLayout.tsx"), /import .*(Navbar|Header|Footer|BottomNav|StoreLayout)/);
});

test("the invitation stands right above Affordable Finds, can be hidden, and leads to the page before the form", () => {
  const home = read("pages/Home.tsx");
  const invite = home.indexOf('show("brandInvite")'), affordable = home.indexOf('show("affordable")');
  assert.ok(invite > 0 && invite < affordable);
  assert.equal((home.slice(invite, affordable).match(/<[A-Z]\w+/g) ?? []).join(), "<BrandInvite", "nothing between the two");
  const keys = HOME_SECTIONS.map(({ key }) => key as string);
  assert.equal(keys.indexOf("brandInvite") + 1, keys.indexOf("affordable"));
  for (const file of ["components/landing/BrandInvite.tsx", "components/landing/StoreOffers.tsx", "components/landing/ServicesAndCategories.tsx"]) {
    assert.match(read(file), /"\/promote-your-brand"/, file);
    assert.doesNotMatch(read(file), /promote-your-brand\/start/, file);
  }
});
