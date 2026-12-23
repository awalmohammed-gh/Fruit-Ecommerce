/**
 * Tests for a seller's running and past boosts (src/utils/boostHistory.ts): the time left, whether shoppers can see one,
 * and what Boost Again fills in. Pure functions, no browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { boostAgain, canRepeat, changedSince, notShownNow, splitBoosts, timeLeft, timeUsed } from "../src/utils/boostHistory.ts";

type Boost = Parameters<typeof splitBoosts>[0][number];
const now = Date.parse("2026-12-23T10:00:00Z");
const after = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
const product = (id: string, boosted = false) => ({ _id: id, name: id, image: "", price: 5, unit: "kg", stock: 4, boosted });
const data = { packages: [{ _id: "p1", name: "Week", days: 7, price: 50 }], storePackages: [{ _id: "s1", name: "Store week", days: 7, price: 100 }], products: [product("kale"), product("okra", true)] };
const bought = (change = {}) => ({ kind: "product" as const, product: "kale", package: { packageId: "p1", name: "Week", days: 7, price: 40 }, ...change });

test("the time left is never rounded up", () => {
  const cases: [number, string][] = [[168, "7 days left"], [167.9, "6 days, 23 hours left"], [47, "1 day, 23 hours left"], [24.5, "1 day left"], [24, "1 day left"], [23.9, "23 hours left"], [1, "1 hour left"], [0.5, "Less than an hour left"], [0, "Ending now"], [-5, "Ending now"]];
  for (const [hours, words] of cases) assert.equal(timeLeft(after(hours), now), words, String(hours));
});

test("the bar goes from 0 to 100 and never past", () => {
  assert.deepEqual([timeUsed(after(0), after(10), now), timeUsed(after(-5), after(5), now), timeUsed(after(-20), after(-10), now), timeUsed(after(1), after(5), now), timeUsed(after(0), after(0), now)], [0, 50, 100, 0, 100]);
});

test("a running boost says when shoppers can't see it", () => {
  const page = { onHome: { product: true, store: true }, products: data.products, store: { advertised: true, hasProducts: true } };
  assert.equal(notShownNow(page, bought()), "");
  assert.match(notShownNow(page, bought({ product: "yam" })), /out of stock or not live/);
  assert.match(notShownNow({ ...page, onHome: { product: false, store: true } }, bought()), /hidden this row.*category and searches still show it/);
  assert.match(notShownNow({ ...page, onHome: { product: true, store: false } }, { kind: "store" }), /hidden this row.*Vendors page still shows/);
  assert.match(notShownNow({ ...page, onHome: { product: false, store: true } }, bought({ product: "yam" })), /out of stock or not live/, "nowhere at all comes first");
  assert.equal(notShownNow(page, { kind: "store" }), "");
  assert.match(notShownNow({ ...page, store: { advertised: true, hasProducts: false } }, { kind: "store" }), /no live product/);
  // The server lists 200 products at most, so with a full list a missing one proves nothing.
  assert.equal(notShownNow({ ...page, products: Array.from({ length: 200 }, (_, at) => product(`x${at}`)) }, bought({ product: "yam" })), "");
});

test("Boost Again finds the same plan and product, at whatever it costs today", () => {
  assert.deepEqual(boostAgain(data, bought(), ""), { packageId: "p1", productId: "kale", reason: "" });
  assert.equal(boostAgain(data, bought({ package: { packageId: "p1", name: "Old name", days: 3, price: 1 } }), "").packageId, "p1", "the ID wins over the name");
  assert.equal(boostAgain(data, bought({ package: { name: "Week", days: 7, price: 40 } }), "").packageId, "p1", "older boosts: name and days");
  for (const gone of [{ packageId: "gone", name: "Week", days: 7, price: 40 }, { name: "Week", days: 14, price: 40 }]) assert.deepEqual(boostAgain(data, bought({ package: gone }), ""), { packageId: null, productId: "kale", reason: "" });
  assert.deepEqual(boostAgain(data, { kind: "store", package: { packageId: "s1", name: "Store week", days: 7, price: 90 } }, ""), { packageId: "s1", reason: "" });
});

test("Boost Again says why not", () => {
  assert.equal(boostAgain(data, bought({ product: "okra" }), "").reason, "Already boosted");
  assert.equal(boostAgain(data, bought({ product: "yam" }), "").reason, "Out of stock or not live");
  assert.equal(boostAgain(data, bought(), "Boosts are off").reason, "Not available now");
  assert.equal(boostAgain({ ...data, packages: [] }, bought(), "").reason, "Not available now");
  assert.equal(boostAgain({ ...data, storePackages: [] }, { kind: "store", package: { name: "x", days: 1, price: 1 } }, "").reason, "Not available now");
  assert.deepEqual(["ended", "failed", "cancelled", "stopped", "problem", "active"].filter((status) => canRepeat({ status } as Boost)), ["ended", "failed", "cancelled"]);
});

test("every boost is shown in one place only", () => {
  const boosts = ["active", "awaiting-payment", "ended", "problem", "stopped", "failed", "cancelled"].map((status) => ({ status }) as Boost);
  const { current, past } = splitBoosts(boosts);
  assert.deepEqual([current.map((boost) => boost.status), past.map((boost) => boost.status)], [["active", "problem"], ["ended", "stopped", "failed", "cancelled"]]);
});

test("a changed price or length is said before paying", () => {
  const money = (value: number) => `GH₵${value}`;
  const plan = { price: 50, days: 7 };
  assert.equal(changedSince(plan, undefined, money), "");
  assert.equal(changedSince(plan, { price: 50, days: 7 }, money), "");
  assert.equal(changedSince(plan, { price: 40, days: 1 }, money), "Last time it was GH₵40 for 1 day. Today it is GH₵50 for 7 days.");
});
