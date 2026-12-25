/** The admin's idle sign-out (security audit GF-04): only a person using the page marks requests as activity. */
import assert from "node:assert/strict";
import test from "node:test";
import { ACTIVE_FOR_MS, activityClock, activityHeader } from "../src/frontApisRoute/activity.ts";

test("opening the page and each use count for a minute; the page's own refreshes after that do not", () => {
  let now = 1_000_000;
  const clock = activityClock(() => now);
  assert.equal(clock.recent(), true, "opening the page is use");
  now += ACTIVE_FOR_MS - 1;
  assert.equal(clock.recent(), true);
  now += 1;
  assert.equal(clock.recent(), false, "a minute later, a refresh is not use");
  clock.used();
  assert.equal(clock.recent(), true, "a click counts again");
  assert.equal(ACTIVE_FOR_MS, 60_000);
});

test("the header says active only then, with the name the server reads", () => {
  assert.deepEqual(activityHeader(), { "X-GreenFarm-Active": "true" }, "just loaded: in use");
});
