/**
 * Tests for the boost package cards' words (src/utils/boostPackages.ts): what each kind promises, and why a seller can't
 * buy one now. Pure functions, no browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { boostBlocked, expectedEnd, openProductBoosts, packageBenefits } from "../src/utils/boostPackages.ts";

type Data = Parameters<typeof boostBlocked>[0];
const product = (id: string, boosted = false) => ({ _id: id, name: id, image: "", price: 5, unit: "kg", stock: 4, boosted });
const boost = (status: string, kind = "product") => ({ kind, status }) as Data["boosts"][number];
const data = (change: Partial<Data> = {}): Data => ({
  enabled: true, onHome: { product: true, store: true }, maxPerSeller: 2, store: { advertised: false, hasProducts: true },
  payWith: { momo: true, earnings: null }, products: [product("kale")], boosts: [], ...change,
});
const owner = { owner: true, ready: true };

test("both kinds can be bought when nothing is in the way", () => {
  assert.deepEqual([boostBlocked(data(), "product", owner), boostBlocked(data(), "store", owner)], ["", ""]);
  assert.equal(boostBlocked(data({ payWith: { momo: false, earnings: 0 } }), "product", owner), "", "earnings are a way to pay");
});

test("what stops both kinds", () => {
  for (const kind of ["product", "store"] as const) {
    assert.match(boostBlocked(data({ enabled: false }), kind, owner), /isn't selling boosts/);
    assert.match(boostBlocked(data(), kind, { owner: false, ready: true }), /Only the owner/);
    assert.match(boostBlocked(data(), kind, { owner: true, ready: false }), /open for orders/);
    assert.match(boostBlocked(data({ payWith: { momo: false, earnings: null } }), kind, owner), /No way to pay/);
  }
});

test("a hidden home page row stops only its own kind", () => {
  const hidden = data({ onHome: { product: false, store: true } });
  assert.match(boostBlocked(hidden, "product", owner), /Sponsored Products row isn't on the home page/);
  assert.equal(boostBlocked(hidden, "store", owner), "");
});

test("the limit counts product boosts running or waiting, not store boosts or ones that are over", () => {
  const boosts = [boost("active"), boost("ended"), boost("stopped"), boost("active", "store")];
  assert.equal(openProductBoosts({ boosts }), 1);
  assert.equal(boostBlocked(data({ boosts }), "product", owner), "");
  assert.match(boostBlocked(data({ boosts: [...boosts, boost("awaiting-payment")] }), "product", owner), /2 of 2 product boosts/);
});

test("products and stores that can't be boosted", () => {
  assert.match(boostBlocked(data({ products: [] }), "product", owner), /live product in stock/);
  assert.match(boostBlocked(data({ products: [product("kale", true)] }), "product", owner), /already have a boost/);
  assert.match(boostBlocked(data({ store: { advertised: true, hasProducts: true } }), "store", owner), /already has a boost/);
  assert.match(boostBlocked(data({ store: { advertised: false, hasProducts: false } }), "store", owner), /at least one live product/);
});

test("the cards promise only the home page rows, and never a place that doesn't exist", () => {
  const all = [...packageBenefits("product"), ...packageBenefits("store")].join(" ");
  assert.match(all, /Sponsored Products on the home page/);
  assert.match(all, /Official Store row on the home page/);
  assert.doesNotMatch(all, /search|categor|recommend|vendors page|guarantee/i);
});

test("the expected end is whole days after today", () => {
  assert.equal(expectedEnd(7, new Date("2026-12-23T10:00:00Z")).toISOString(), "2026-12-30T10:00:00.000Z");
});
