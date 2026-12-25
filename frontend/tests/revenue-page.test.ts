// The Revenue page's own sums (src/pages/admin/lib/revenuePage.ts) and its chart axis.
import test from "node:test";
import assert from "node:assert/strict";
import { axisScale } from "../src/pages/admin/lib/chartScale.ts";
import { incomeColumns, SOURCE_INFO } from "../src/pages/admin/lib/incomeSources.ts";
import { changeAgainst, headlineFigures, labelEvery, moneyShares, revenueFilters, sourceRows, unitFits, usualUnit } from "../src/pages/admin/lib/revenuePage.ts";
import type { Income } from "../src/frontApisRoute/finance.ts";

const none = { "own-goods": 0, commission: 0, delivery: 0, "product-boosts": 0, "store-adverts": 0, "brand-adverts": 0 };
const income: Income = {
  days: 30, since: "2026-12-01T00:00:00Z", until: "2026-12-03T00:00:00Z", unit: "day",
  sources: [{ key: "own-goods", amount: 60, count: 2 }, { key: "commission", amount: 0, count: 0 }, { key: "delivery", amount: 30, count: 2 }, { key: "product-boosts", amount: 0, count: 0 }, { key: "store-adverts", amount: 100, count: 1 }, { key: "brand-adverts", amount: 10, count: 1 }],
  buckets: [
    { start: "2026-12-01T00:00:00Z", end: "2026-12-02T00:00:00Z", values: { ...none, "own-goods": 60, delivery: 30 }, refunds: 5.5, received: 120, sellers: 20, tax: 5 },
    { start: "2026-12-02T00:00:00Z", end: "2026-12-03T00:00:00Z", values: { ...none, "store-adverts": 100, "brand-adverts": 10 }, refunds: 0, received: 110, sellers: 0, tax: 0 },
  ],
  income: { gross: 200, refunds: 5.5, net: 194.5 },
  received: { customers: 120, orders: 2, boosts: 100, fromEarnings: 0, brands: 10, total: 230, settled: 200, greenfarm: 200, sellers: 20, riders: 5, tax: 5 },
  refunds: { count: 1, total: 5.5, greenfarm: 5.5, tax: 0 }, previous: { income: 100, received: 0, sellers: 40, tax: 5 }, owedToSellers: 20,
};

test("a change is a percentage of the period before, and nothing is made up when there was nothing before", () => {
  assert.deepEqual(changeAgainst(112.4, 100), { way: "up", text: "+12.4%" });
  assert.deepEqual(changeAgainst(50, 100), { way: "down", text: "-50%" });
  assert.deepEqual(changeAgainst(100.01, 100), { way: "same", text: "0%" });
  assert.deepEqual(changeAgainst(0, 0), { way: "same", text: "0%" });
  assert.equal(changeAgainst(40, 0), null);
  assert.equal(changeAgainst(40, -10), null);
});

test("sources run from most to least money, keep their order when equal, and share the whole", () => {
  const rows = sourceRows(income);
  assert.deepEqual(rows.map((row) => row.key), ["store-adverts", "own-goods", "delivery", "brand-adverts", "commission", "product-boosts"]);
  assert.equal(rows.reduce((sum, row) => sum + row.share, 0), 100);
  assert.ok(sourceRows({ sources: income.sources.map((source) => ({ ...source, amount: 0 })), income: { gross: 0, refunds: 0, net: 0 } }).every((row) => row.share === 0));
});

test("the ring's pieces follow each other round it, riders only when they earned, below zero without a piece", () => {
  const parts = moneyShares(income);
  assert.deepEqual(parts.map((part) => part.owner), ["greenfarm", "sellers", "riders", "tax"]);
  assert.equal(parts.reduce((sum, part) => sum + part.amount, 0), income.received.total);
  parts.forEach((part, index) => assert.ok(Math.abs(part.start - parts.slice(0, index).reduce((sum, before) => sum + before.share, 0)) < 1e-9));
  const below = moneyShares({ received: { ...income.received, sellers: -20, riders: 0, tax: 0 } });
  assert.deepEqual(below.map((part) => [part.owner, part.share]), [["greenfarm", 100], ["sellers", 0], ["tax", 0]]);
  assert.ok(moneyShares({ received: { ...income.received, greenfarm: 0, sellers: 0, riders: 0, tax: 0 } }).every((part) => part.share === 0));
});

test("each card's line adds up to its figure, in at most ten points", () => {
  const month = { ...income, buckets: Array.from({ length: 30 }, () => ({ ...income.buckets[0]!, received: 4 })) };
  assert.deepEqual(headlineFigures(month).collected.line, Array.from({ length: 10 }, () => 12));
  for (const { value, line } of Object.values(headlineFigures(income))) assert.equal(Math.round(line.reduce((sum, part) => sum + part, 0) * 100) / 100, value);
});

test("the chart: usual columns, what fits, dates that don't touch, and a round axis", () => {
  assert.deepEqual([7, 30, 90, 365].map(usualUnit), ["day", "day", "week", "month"]);
  assert.deepEqual([unitFits("day", 90), unitFits("day", 365), unitFits("week", 365)], [true, false, true]);
  for (const columns of [1, 7, 13, 30, 53, 90]) assert.ok(columns / labelEvery(columns) <= 7);
  assert.deepEqual(axisScale(270), { top: 300, ticks: [0, 100, 200, 300] });
  assert.equal(axisScale(0).top, 100);
  assert.deepEqual(incomeColumns(income).map((column) => column.total), [90, 110]);
  assert.equal(new Set(Object.values(SOURCE_INFO).map((info) => info.color)).size, 6, "every source has its own colour");
});

test("the page's choices come from the address; what isn't offered is ignored", () => {
  assert.deepEqual(revenueFilters(new URLSearchParams("")), { days: 30, source: "", filter: "", q: "", page: 1, limit: 10 });
  assert.deepEqual(revenueFilters(new URLSearchParams("days=90&source=delivery&status=waiting&q=lake&page=3&rows=50")), { days: 90, source: "delivery", filter: "waiting", q: "lake", page: 3, limit: 50 });
  assert.deepEqual(revenueFilters(new URLSearchParams("days=4&source=tax&status=lost&page=-2&rows=7")), { days: 30, source: "", filter: "", q: "", page: 1, limit: 10 });
});
