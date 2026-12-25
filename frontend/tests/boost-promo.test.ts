/** Tests for the running boosts on the seller's Home page (src/utils/boostPromo.ts). Pure functions, no browser. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { endsSoon } from "../src/utils/boostPromo.ts";

const now = Date.parse("2026-12-23T10:00:00Z");

test("a boost ends soon in its last day", () => {
  assert.deepEqual([-1, 1, 23.9, 24, 48].map((hours) => endsSoon(new Date(now + hours * 3_600_000).toISOString(), now)), [true, true, true, false, false]);
});
