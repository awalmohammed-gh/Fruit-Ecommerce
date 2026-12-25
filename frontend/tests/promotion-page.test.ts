/** The admin Promotions page's rules, the campaign form's data, and what a shopper's browser counts. */
import assert from "node:assert/strict";
import test from "node:test";
import { endAfter, filtersFrom, firstProblemStep, isFiltered, lengthText, openRate, progress, runText, stepFrom } from "../src/pages/admin/lib/promotionPage.ts";
import { formOf, hiddenBecause, inputOf, moved, sameForm } from "../src/pages/admin/promotions/campaignForm.ts";
import { campaignCounter } from "../src/utils/campaignCounts.ts";
import type { CampaignDetail, CampaignPick } from "../src/frontApisRoute/promotions.ts";

const now = Date.parse("2026-12-25T12:00:00Z"), day = 86_400_000, at = (days: number) => new Date(now + days * day).toISOString();

test("the list's filters come from the address, and values nobody offers are ignored", () => {
  assert.deepEqual(filtersFrom(new URLSearchParams("q= fruit &status=running&placement=home&range=past30&sort=views&page=3")), { q: "fruit", status: "running", placement: "home", range: "past30", sort: "views", page: 3 });
  const odd = filtersFrom(new URLSearchParams("status=$ne&placement=footer&range=ever&sort=price&page=-2"));
  assert.deepEqual(odd, { q: "", status: "", placement: "", range: "", sort: "", page: 1 });
  assert.equal(isFiltered(odd), false);
  assert.equal(isFiltered({ ...odd, sort: "name" }), false, "an order hides nothing");
  assert.equal(isFiltered({ ...odd, q: "a" }), true);
});

test("a campaign's time is told in plain words", () => {
  assert.equal(runText({ state: "running", startsAt: at(-2), endsAt: at(4.5) }, now), "5 days left");
  assert.equal(runText({ state: "running", startsAt: at(-2), endsAt: at(0.4) }, now), "Last day");
  assert.equal(runText({ state: "scheduled", startsAt: at(3), endsAt: at(9) }, now), "Starts in 3 days");
  assert.equal(runText({ state: "scheduled", startsAt: at(0.2), endsAt: at(9) }, now), "Starts within a day");
  assert.equal(runText({ state: "ended", startsAt: at(-9), endsAt: at(-1) }, now), "");
  assert.equal(progress({ startsAt: at(-1), endsAt: at(3) }, now), 25);
  assert.equal(progress({ startsAt: at(-5), endsAt: at(-1) }, now), 100);
  assert.equal(progress({ startsAt: at(1), endsAt: at(1) }, now), 0);
  assert.equal(lengthText(at(0), at(7)), "7 days");
  assert.equal(lengthText(at(0), at(1.25)), "1 day and 6 hours");
  assert.equal(lengthText(at(0), at(-1)), "");
  assert.equal(lengthText("", at(1)), "");
  assert.equal(endAfter(at(0), 3), at(3));
  assert.equal(endAfter("", 3), "");
});

test("the rate is only told once someone saw the banner", () => {
  assert.equal(openRate({ views: 0, clicks: 0 }), null);
  assert.equal(openRate({ views: 1840, clicks: 212 }), "11.5%");
});

test("the form opens the right step, and the first one that needs something", () => {
  assert.equal(stepFrom(null, false), 1);
  assert.equal(stepFrom(null, true), 4);
  assert.equal(stepFrom("3", true), 3);
  assert.equal(stepFrom("9", false), 1);
  assert.equal(firstProblemStep({ dates: "x", contents: "y" }), 2);
  assert.equal(firstProblemStep({ places: "x", dates: "y" }), 1);
  assert.equal(firstProblemStep({}), null);
  assert.equal(firstProblemStep({ contents: undefined }), null);
});

const pick = (id: string, change: Partial<CampaignPick> = {}): CampaignPick => ({ _id: id, name: id, slug: id, image: "", price: 8, originalPrice: 10, discount: 20, seller: { name: "Ama", slug: "ama" }, live: true, onSale: true, inStock: true, ...change });

test("a new campaign shows everywhere for a week, and the server is sent only product IDs", () => {
  const form = formOf(null, new Date(now + 1_234_567));
  assert.deepEqual(form.placements, ["home", "deals"]);
  assert.equal(Date.parse(form.endsAt) - Date.parse(form.startsAt), 7 * day);
  assert.equal(new Date(form.startsAt).getMinutes(), 0);
  const input = inputOf({ ...form, name: "Farm Fresh Deals", picks: [pick("a"), pick("b")] });
  assert.equal(input.slug, "farm-fresh-deals", "an empty address comes from the name");
  assert.deepEqual(input.products, ["a", "b"]);
  assert.equal("picks" in input, false);
});

test("a saved campaign is unchanged until something that is sent changes", () => {
  const saved = { campaign: { name: "Deals", slug: "deals", note: "", placements: ["home"], headline: "", banner: "", startsAt: at(0), endsAt: at(7), mode: "products", products: [pick("a"), pick("b")], category: "", minDiscount: null } } as unknown as CampaignDetail;
  const form = formOf(saved);
  assert.equal(form.minDiscount, 10);
  assert.equal(sameForm(form, formOf(saved)), true);
  assert.equal(sameForm(form, { ...form, picks: [pick("a", { price: 5 }), pick("b")] }), true, "a price isn't the campaign's");
  assert.equal(sameForm(form, { ...form, picks: moved(form.picks, 0, 1) }), false, "the order is");
  assert.equal(sameForm(form, { ...form, note: "x" }), false);
});

test("a chosen product says why shoppers don't see it", () => {
  assert.equal(hiddenBecause(pick("a")), "");
  assert.equal(hiddenBecause(pick("a", { live: false, inStock: false })), "Not in the store");
  assert.equal(hiddenBecause(pick("a", { onSale: false })), "No discount now");
  assert.equal(hiddenBecause(pick("a", { inStock: false })), "Sold out");
});

test("a visit counts each thing once, and an opened banner was also seen", () => {
  const sent: unknown[] = [], count = campaignCounter((...parts: unknown[]) => { sent.push(parts); });
  count("opened");
  count("opened");
  count("seen");
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent[0]), /seen/);
  assert.match(JSON.stringify(sent[0]), /opened/);
  count("product", "a");
  count("product", "a");
  count("product", "b");
  assert.equal(sent.length, 3);
});
