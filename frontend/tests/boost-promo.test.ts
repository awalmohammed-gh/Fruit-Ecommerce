/** Tests for the boost card on the seller's Home page (src/utils/boostPromo.ts). Pure functions, no browser. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { endsSoon, hideKey, HIDE_DAYS, inviteHidden } from "../src/utils/boostPromo.ts";

const DAY = 86_400_000, now = Date.parse("2026-12-23T10:00:00Z");

test("a closed invitation comes back after 14 days", () => {
  assert.equal(HIDE_DAYS, 14);
  assert.deepEqual([0, 1, 13.9, 14, 30].map((days) => inviteHidden(String(now - days * DAY), now)), [true, true, true, false, false]);
});

test("a missing, odd or future value never hides it", () => {
  for (const saved of [null, "", "x", "1e999", String(now + DAY)]) assert.equal(inviteHidden(saved, now), false, String(saved));
  assert.notEqual(hideKey("lake-farm"), hideKey("hill-farm"), "each business has its own");
});

test("a boost ends soon in its last day", () => {
  assert.deepEqual([-1, 1, 23.9, 24, 48].map((hours) => endsSoon(new Date(now + hours * 3_600_000).toISOString(), now)), [true, true, true, false, false]);
});
