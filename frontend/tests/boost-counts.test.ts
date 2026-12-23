/** Counting views and openings of paid boosts (src/utils/boostCounts.ts). Pure, no browser. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { boostCounter, byPlace, seenAndOpened, type BoostItem } from "../src/utils/boostCounts.ts";

function setup(own?: (seller: string) => boolean) {
  const sent: BoostItem[][] = [], timers: (() => void)[] = [];
  return { sent, timers, ...boostCounter((items) => sent.push(items), (run) => timers.push(run), own) };
}
const kale = { place: "home" as const, product: "kale" }, farm = { place: "vendors" as const, store: "lake-farm" };

test("cards seen together go in one request, each once for a page view", () => {
  const { sent, timers, count } = setup(), visit = {}, other = {};
  count(visit, kale, "seen"); count(visit, kale, "seen"); count(other, farm, "seen");
  assert.deepEqual([sent.length, timers.length], [0, 1]);
  timers[0]!();
  assert.deepEqual(sent, [[{ ...kale, what: "seen" }, { ...farm, what: "seen" }]]);
  count({}, kale, "seen"); // the page opened again: a new list, a new view
  timers[1]!();
  assert.deepEqual(sent[1], [{ ...kale, what: "seen" }]);
});

test("opening goes at once and counts as seen too, never twice", () => {
  const { sent, timers, count, flush } = setup(), visit = {};
  count(visit, kale, "opened"); count(visit, kale, "opened"); count(visit, kale, "seen");
  assert.deepEqual(sent, [[{ ...kale, what: "seen" }, { ...kale, what: "opened" }]]);
  timers[0]!(); flush();
  assert.equal(sent.length, 1, "nothing empty is sent");
});

test("leaving the page sends what is waiting, at most 40 in one request", () => {
  const { sent, count, flush } = setup();
  for (let at = 0; at < 45; at += 1) count({}, { place: "home", product: String(at) }, "seen");
  flush();
  assert.deepEqual(sent.map((items) => items.length), [40, 5]);
});

test("the visitor's own store isn't counted, even when that is known only later", () => {
  const mine = new Set<string>(), { sent, timers, count } = setup((seller) => mine.has(seller));
  count({}, kale, "seen", "lake-farm"); count({}, farm, "seen", "lake-farm"); count({}, { place: "home", product: "yam" }, "seen", "hill-farm"); count({}, { place: "home", product: "okra" }, "seen");
  mine.add("lake-farm");
  timers[0]!();
  assert.deepEqual(sent, [[{ place: "home", product: "yam", what: "seen" }, { place: "home", product: "okra", what: "seen" }]], "and who the seller is stays here");
  count({}, kale, "opened", "lake-farm");
  assert.equal(sent.length, 1, "nothing empty is sent");
});

test("the seller's words", () => {
  assert.equal(seenAndOpened({ views: 1204, clicks: 31 }), "1,204 seen, 31 opened");
  assert.deepEqual(byPlace({ views: 5, clicks: 1, places: [{ place: "home", views: 4, clicks: 1 }, { place: "search", views: 1, clicks: 0 }] }),
    [{ name: "Home page", text: "4 seen, 1 opened" }, { name: "Searches", text: "1 seen, 0 opened" }]);
});
