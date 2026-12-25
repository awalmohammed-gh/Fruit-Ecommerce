/**
 * Tests for the promotion campaign helpers (src/utils/promotions.ts): the derived address, datetime-local
 * conversion, the "ends in" wording and the form checks. Pure functions, no browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { campaignSlug, endsText, formProblems, fromLocalInput, localInput } from "../src/utils/promotions.ts";

test("campaign addresses are derived like the server does", () => {
  assert.equal(campaignSlug("Harmattan Fruit Week!"), "harmattan-fruit-week");
  assert.equal(campaignSlug("  Fruit & Veg  "), "fruit-veg");
  assert.equal(campaignSlug("Crème brûlée"), "creme-brulee");
  assert.equal(campaignSlug("a".repeat(59) + " b"), "a".repeat(59));
});

test("datetime-local values round-trip in the browser's zone", () => {
  const iso = new Date(2026, 11, 18, 9, 30).toISOString();
  assert.equal(localInput(iso), "2026-12-18T09:30");
  assert.equal(fromLocalInput("2026-12-18T09:30"), iso);
  assert.equal(localInput("not a date"), "");
  assert.equal(fromLocalInput(""), "");
});

test("the time left reads in calendar days", () => {
  const now = new Date(2026, 11, 18, 22, 0);
  assert.equal(endsText(new Date(2026, 11, 18, 23, 0).toISOString(), now), "Ends today");
  assert.equal(endsText(new Date(2026, 11, 19, 1, 0).toISOString(), now), "Ends tomorrow");
  assert.equal(endsText(new Date(2026, 11, 23).toISOString(), now), "Ends in 5 days");
  assert.equal(endsText(new Date(2027, 0, 9).toISOString(), now), "Ends 9 Jan");
});

test("the form shows the server's checks before saving", () => {
  const limits = { days: 92, minDiscount: { min: 1, max: 90 } };
  const now = Date.parse("2026-12-18T12:00:00Z");
  const form = { name: "Fruit Week", slug: "", startsAt: "2026-12-18T00:00:00Z", endsAt: "2026-12-25T00:00:00Z", mode: "products" as const, products: ["a"], category: "", minDiscount: 10, placements: ["home"] };
  assert.deepEqual(formProblems(form, limits, now), {});
  assert.equal(formProblems({ ...form, name: " " }, limits, now).name, "Give the campaign a name");
  assert.equal(formProblems({ ...form, slug: "Fruit Week" }, limits, now).slug, "Use lowercase letters, numbers and dashes");
  assert.equal(formProblems({ ...form, endsAt: "2026-12-17T00:00:00Z" }, limits, now).dates, "The campaign must end after it starts");
  assert.equal(formProblems({ ...form, startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-10T00:00:00Z" }, limits, now).dates, "Choose an end date in the future");
  assert.equal(formProblems({ ...form, endsAt: "2027-04-01T00:00:00Z" }, limits, now).dates, "A campaign can run for at most 92 days");
  assert.equal(formProblems({ ...form, placements: [] }, limits, now).places, "Choose at least one place for the banner");
  assert.equal(formProblems({ ...form, products: [] }, limits, now).contents, "Add at least one product");
  assert.equal(formProblems({ ...form, mode: "category" }, limits, now).contents, "Choose a category");
  assert.equal(formProblems({ ...form, mode: "category", category: "fruit", minDiscount: 95 }, limits, now).contents,
    "The smallest discount must be a whole number from 1 to 90 percent");
});
