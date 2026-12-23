/** The figures at the top of the admin Boosts page (src/pages/admin/lib/boostStats.ts). A pure function, no browser. */
import test from "node:test";
import assert from "node:assert/strict";
import { boostStats } from "../src/pages/admin/lib/boostStats.ts";
import type { ProductBoost } from "../src/frontApisRoute/boosts.ts";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-23T12:00:00Z");
const day = (days: number) => new Date(NOW + days * DAY).toISOString();

/** An advert made and paid `paid` days ago (null: never paid), ending in `ends` days. */
const advert = (values: { kind?: "product" | "store"; status?: ProductBoost["status"]; price?: number; paid?: number | null; ends?: number }): ProductBoost => {
  const { kind = "product", status = "ended", price = 50, paid = 1, ends } = values;
  return {
    _id: "a", kind, vendorId: "v", package: { name: "One week", days: 7, price }, status, note: "", by: "", createdAt: day(-(paid ?? 1)),
    startsAt: null, endsAt: ends === undefined ? null : day(ends), payment: { method: "momo", paidAt: paid === null ? null : day(-paid) },
  };
};

test("revenue: paid boosts of the last 30 days beside the 30 before, deleted ones too, unpaid ones never", () => {
  const list = [advert({ price: 50.1, paid: 2 }), advert({ price: 20.2, paid: 29, status: "stopped" }), advert({ price: 40, paid: 31 }), advert({ price: 900, paid: 61 }), advert({ price: 70, paid: null, status: "failed" })];
  assert.deepEqual(boostStats(list, [advert({ price: 30, paid: 5 })], NOW).revenue, { now: 100.3, before: 40 });
});

test("revenue is left out when it could be wrong", () => {
  assert.equal(boostStats([advert({})], null, NOW).revenue, null, "the deleted adverts couldn't be loaded");
  const recent = Array.from({ length: 100 }, () => advert({ price: 1, paid: 3 }));
  assert.equal(boostStats(recent, [], NOW).revenue, null, "a full list of recent adverts may hide older ones");
  const old = [...recent.slice(1), advert({ price: 1, paid: 61 })];
  assert.deepEqual(boostStats(old, [], NOW).revenue, { now: 99, before: 0 }, "a full list that reaches back 60 days hides nothing");
});

test("counts: running by kind, payments not finished, and what ends in the next 3 days", () => {
  const stats = boostStats([
    advert({ status: "active", ends: 2 }), advert({ status: "active", ends: 3 }), advert({ status: "active", ends: 4 }), advert({ kind: "store", status: "active", ends: 1 }),
    advert({ status: "active", ends: -0.1 }), advert({ status: "awaiting-payment", paid: null }), advert({ status: "problem", paid: null }), advert({ status: "problem", paid: null }),
  ], [], NOW);
  assert.deepEqual(stats.running, { products: 3, stores: 1 }, "one whose last moment has passed no longer runs");
  assert.deepEqual(stats.payments, { waiting: 1, toCheck: 2 });
  assert.equal(stats.expiring, 3);
  assert.equal(stats.onlyLatest, false);
});

test("nothing yet: zeros, not errors", () => {
  assert.deepEqual(boostStats([], [], NOW), { revenue: { now: 0, before: 0 }, running: { products: 0, stores: 0 }, payments: { waiting: 0, toCheck: 0 }, expiring: 0, onlyLatest: false });
});
