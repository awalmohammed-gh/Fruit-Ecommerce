/**
 * The page for brands and the home page's invitation: the tour of the places, the name in the example, what the form
 * already knows when it opens, and where the links lead. Pure functions and the source files; no browser.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { firstAnswers, PLANS, problemsOf, STEPS } from "../src/pages/promoteBrand/form.ts";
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
});

test("the plan is chosen only on the plans page; the form sends anyone without one there, and changing it loses no answers", () => {
  const form = read("pages/promoteBrand/PromoteBrand.tsx");
  assert.equal(PLANS, "/promote?for=brand");
  assert.match(form, /if \(!form\.package\) return <Navigate to=\{PLANS\} replace \/>/);
  assert.doesNotMatch(form + read("pages/promoteBrand/Steps.tsx"), /name="package"/, "no second list of packages");
  assert.deepEqual([...STEPS], ["Picture", "Details"]);
  const before = { ...firstAnswers("starter", "Golden Oil"), message: "Our new oil", email: "a@b.com" };
  const after = firstAnswers("full", "Golden Oil", before);
  assert.deepEqual([after.package, after.message, after.email], ["full", "Our new oil", "a@b.com"]);
  assert.deepEqual(Object.keys(problemsOf(0, firstAnswers("full", ""), { wide: null, phone: null }, null)), ["picture", "message"]);
  assert.ok(problemsOf(1, firstAnswers("full", ""), { wide: null, phone: null }, null).email);
});

test("the pages for brands are outside the store: their own layout, without the store's header", () => {
  const app = read("App.tsx"), own = app.slice(app.indexOf("<Route element={<BrandRequestLayout />}>"));
  const inside = own.slice(0, own.indexOf("</Route>"));
  for (const path of ["", "/start", "/pay", "/results"]) assert.ok(inside.includes(`path="/promote-your-brand${path}"`), path);
  assert.doesNotMatch(read("layout/BrandRequestLayout.tsx"), /import .*(Navbar|Header|Footer|BottomNav|StoreLayout)/);
});

test("the invitation stands right below the popular products, can be hidden, and leads to the plans", () => {
  const home = read("pages/Home.tsx");
  const popular = home.indexOf('show("popular")'), invite = home.indexOf('show("brandInvite") &&');
  assert.ok(popular > 0 && popular < invite);
  assert.equal((home.slice(popular, invite).match(/<[A-Z]\w+/g) ?? []).join(), "<ProductShelf", "nothing between the two");
  const keys = HOME_SECTIONS.map(({ key }) => key as string);
  assert.equal(keys.indexOf("popular") + 1, keys.indexOf("brandInvite"));
  assert.match(read("components/landing/BrandInvite.module.css"), /@media\s*\(max-width:\s*767px\)\s*\{[^}]*\.invite\s*\{\s*display:\s*none/, "the banner is not on phones");
  for (const file of ["components/landing/BrandInvite.tsx", "components/landing/StoreOffers.tsx", "components/landing/ServicesAndCategories.tsx", "layout/Footer.tsx"]) {
    assert.match(read(file), /"\/promote\?for=brand"/, file);
    assert.doesNotMatch(read(file), /"\/promote-your-brand/, file);
  }
});

test("the slide for brands in the hero has its own switch, so hiding the banner doesn't hide it", () => {
  const home = read("pages/Home.tsx");
  assert.match(home, /<Hero showBrandInvite=\{show\("brandSlide"\)\} \/>/);
  assert.equal(home.match(/show\("brandInvite"\)/g)?.length, 1, "the banner's switch is used once, for the banner");
  assert.equal(HOME_SECTIONS[0].key, "brandSlide", "first in the list, like the hero on the page");
  const server = readFileSync(new URL("../../backend/config/homeSections.ts", import.meta.url), "utf8");
  assert.match(server, /'brandSlide', 'deals'/, "the server accepts the same switch");
});
