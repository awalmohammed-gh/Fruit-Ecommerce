/**
 * Tests for the boost package cards' words (src/utils/boostPackages.ts): what each kind promises, and why a seller can't
 * buy one now; the places of a package (src/utils/boostPlaces.ts); and the Super Admin's changes to a list of packages (src/utils/boostPackageList.ts). Pure functions, no browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { boostBlocked, expectedEnd, homeHidden, openProductBoosts, packageBenefits } from "../src/utils/boostPackages.ts";
import { placeLabel, PLACES, placesOf, placeWords } from "../src/utils/boostPlaces.ts";
import { movePackage, packageProblem, putPackage } from "../src/utils/boostPackageList.ts";

type Data = Parameters<typeof boostBlocked>[0];
const product = (id: string, boosted = false) => ({ _id: id, name: id, image: "", price: 5, unit: "kg", stock: 4, boosted });
const boost = (status: string, kind = "product") => ({ kind, status }) as Data["boosts"][number];
const data = (change: Partial<Data> = {}): Data => ({
  enabled: true, onHome: { product: true, store: true }, packages: [{ _id: "p1", name: "Week", days: 7, price: 40 }], storePackages: [{ _id: "s1", name: "Week", days: 7, price: 90 }], maxPerSeller: 2, store: { advertised: false, hasProducts: true },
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
  const searches = { _id: "p2", name: "Searches", days: 7, price: 20, places: ["search" as const] };
  const mixed = data({ ...hidden, packages: [...hidden.packages, searches] });
  assert.equal(boostBlocked(mixed, "product", owner), "", "a plan without the home page can still be bought");
  assert.deepEqual(mixed.packages.map((pack) => homeHidden(mixed, "product", pack)), [true, false]);
  assert.equal(homeHidden(data(), "product", mixed.packages[0]!), false);
});

test("places: in one order, and older packages keep the places boosts had", () => {
  assert.deepEqual(placesOf("product", ["search", "home"]), ["home", "search"]);
  for (const none of [undefined, null, []]) assert.deepEqual([placesOf("product", none), placesOf("store", none)], [["home", "category", "search"], ["home", "vendors"]]);
  assert.equal(placeLabel("product"), "On the home page, in its category and in matching searches");
  assert.equal(placeWords("store", ["vendors"]), "on the Vendors page");
});

test("the places offered are the server's, and each has its words", async () => {
  const server = await import("../../backend/config/boostPlaces.ts");
  for (const kind of ["product", "store"] as const) {
    assert.deepEqual(PLACES[kind].map(({ place }) => place), [...server.KIND_PLACES[kind]]);
    assert.deepEqual(placesOf(kind), server.placesOf(kind), "the same places for older packages");
    for (const { place, words } of PLACES[kind]) {
      assert.equal(server.placeWords(kind, [place]), words);
      assert.equal(packageBenefits(kind, [place]).length, packageBenefits(kind, PLACES[kind].map((entry) => entry.place)).length - PLACES[kind].length + 1, `${kind} ${place} has its own benefit`);
    }
  }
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

test("the cards promise the places of the package, each for its own kind, and nothing more", () => {
  assert.doesNotMatch(packageBenefits("product", ["search"]).join(" "), /home page|category/);
  assert.doesNotMatch(packageBenefits("store", ["vendors"]).join(" "), /home page/);
  const product = packageBenefits("product").join(" "), store = packageBenefits("store").join(" ");
  assert.match(product, /Sponsored Products on the home page.*in its category.*in searches/);
  assert.match(store, /Official Store row on the home page.*Vendors page/);
  assert.doesNotMatch(product, /vendors page/i);
  assert.doesNotMatch(store, /search|categor/i);
  assert.doesNotMatch(product + store, /recommend|guarantee|first place|views|clicks/i);
});

test("packages move one place, and never off the ends", () => {
  const list = ["a", "b", "c"];
  assert.deepEqual([movePackage(list, 1, -1), movePackage(list, 1, 1)], [["b", "a", "c"], ["a", "c", "b"]]);
  for (const [index, by] of [[0, -1], [2, 1], [-1, 1], [3, -1]] as const) assert.deepEqual(movePackage(list, index, by), list);
  assert.deepEqual(list, ["a", "b", "c"], "the list given is not changed");
});

test("adding or editing a package keeps the order, and the badge goes to one package only", () => {
  const list = [{ _id: "1", name: "Week", days: 7, price: 40, recommended: true }, { _id: "2", name: "Month", days: 30, price: 120 }];
  const names = (packs: { name: string; recommended?: boolean }[]) => packs.map((pack) => `${pack.name}${pack.recommended ? "*" : ""}`);
  assert.deepEqual(names(putPackage(list, null, { name: "Day", days: 1, price: 5 })), ["Week*", "Month", "Day"]);
  assert.deepEqual(names(putPackage(list, 1, { ...list[1]!, recommended: true })), ["Week", "Month*"]);
  assert.deepEqual(names(putPackage(list, 0, { ...list[0]!, recommended: false })), ["Week", "Month"]);
});

test("what is wrong with a package being typed", () => {
  const typed = { name: "Week", days: "7", price: "19.99", places: ["home"] };
  assert.equal(packageProblem(typed), "");
  assert.match(packageProblem({ ...typed, name: "  " }), /name/);
  assert.match(packageProblem({ ...typed, places: [] }), /at least one place/);
  for (const days of ["", "0", "61", "1.5"]) assert.match(packageProblem({ ...typed, days }), /1 to 60/);
  for (const price of ["", "0.5", "100001", "10.555"]) assert.match(packageProblem({ ...typed, price }), /price/);
});

test("the expected end is whole days after today", () => {
  assert.equal(expectedEnd(7, new Date("2026-12-23T10:00:00Z")).toISOString(), "2026-12-30T10:00:00.000Z");
});
