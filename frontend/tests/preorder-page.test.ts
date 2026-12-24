/**
 * The admin Pre-orders page's rules (pages/admin/lib/preorderPage.ts): filters in the address, dates and statuses in
 * words, how full a listing is, the four cards, and which listings can be stopped, opened and changed together.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { byProduct, canReopen, canStop, dayRange, filtersFrom, listingId, percentTaken, preorderCards, statusText } from "../src/pages/admin/lib/preorderPage.ts";

const read = (query: string) => filtersFrom(new URLSearchParams(query), 20);
const farm = "0123456789abcdef01234567";
const own = { _id: "000000000000000000000001", name: "GreenFarm", slug: "greenfarm", suspended: false, own: true };
const vendor = { ...own, _id: farm, name: "Volta Farm", own: false };

test("filters come from the address, and values nobody offers are ignored", () => {
  assert.deepEqual(read(`state=waiting&q=yam&dates=arrive-7&vendor=${farm}&category=grains&page=3&rows=50`), { owner: "", state: "waiting", q: "yam", dates: "arrive-7", vendor: farm, category: "grains", page: 3, limit: 50 });
  assert.deepEqual(read("state=lost&dates=soon&vendor=x&page=-2&rows=7"), { owner: "", state: "", q: "", dates: "", vendor: "", category: "", page: 1, limit: 20 });
  assert.equal(read("state=overdue").state, "late", "links in older notifications");
  const side = read(`view=own&vendor=${farm}`);
  assert.deepEqual([side.owner, side.vendor], ["own", ""], "GreenFarm's own side has one seller");
});

test("days and periods read short, whatever month or year they cross", () => {
  assert.equal(dayRange("2026-12-26T00:00:00.000Z"), "26 Dec 2026");
  assert.equal(dayRange("2026-12-26T00:00:00.000Z", "2026-12-26T23:59:59.999Z"), "26 Dec 2026");
  assert.equal(dayRange("2026-12-23T00:00:00.000Z", "2026-12-24T00:00:00.000Z"), "23 – 24 Dec 2026");
  assert.equal(dayRange("2026-12-28T00:00:00.000Z", "2027-01-03T00:00:00.000Z"), "28 Dec – 03 Jan 2027");
});

test("a listing's status says why it takes no pre-orders", () => {
  const says = (status: "open" | "waiting" | "late" | "closed", state: "open" | "full" | "upcoming" | "paused" | "stopped" | "hidden" | "closed", seller = vendor) => {
    const { label, reason } = statusText({ status, state, seller, opensAt: "2027-01-05T00:00:00.000Z" });
    return [label, reason];
  };
  assert.deepEqual(says("open", "open"), ["Open", ""]);
  assert.deepEqual(says("open", "upcoming"), ["Open", "Opens 5 Jan"]);
  assert.deepEqual(says("waiting", "full"), ["Waiting for Stock", "Fully reserved"]);
  assert.deepEqual(says("late", "full"), ["Late", ""]);
  assert.deepEqual([says("closed", "paused")[1], says("closed", "paused", own)[1]], ["Stopped by the seller", "Stopped by GreenFarm"]);
  assert.deepEqual(says("closed", "hidden"), ["Closed", "Not on sale in the shop"]);
  assert.equal(listingId({ variantId: "0123456789abcdef01234567" }), "#01234567");
});

test("the bar is never empty with a reservation, nor full with a place left", () => {
  const taken = (reserved: number, limit: number) => percentTaken({ reserved, limit });
  assert.deepEqual([taken(0, 100), taken(64, 200), taken(1, 1000), taken(999, 1000), taken(50, 50)], [0, 32, 1, 99, 100]);
});

test("the cards compare real weeks, and say so when there is nothing to compare", () => {
  const flat = Array<number>(14).fill(0), weeks = (before: number, now: number) => flat.map((_, day) => (day === 2 ? before : day === 9 ? now : 0));
  const cards = (figures: object) => preorderCards({ orders: 5, value: 100, waiting: 2, overdue: 0, delayed: 0, lines: { orders: flat, value: flat, arriving: flat, late: flat }, ...figures });
  const some = cards({ lines: { orders: weeks(4, 5), value: weeks(200, 150), arriving: flat, late: flat } });
  assert.deepEqual(some.slice(0, 2).map(({ change, note }) => [change, note]), [[25, "vs week before"], [-25, "vs week before"]]);
  const fresh = cards({ lines: { orders: weeks(0, 3), value: weeks(0, 90), arriving: flat, late: flat } });
  assert.deepEqual(fresh.slice(0, 2).map(({ change, note }) => [change, note]), [[null, "3 new in 7 days"], [null, "With delivery, not sales yet"]]);
  assert.equal(cards({})[0]!.note, "None placed in 14 days");
  assert.deepEqual([cards({})[3]!.note, cards({})[3]!.alert], ["Everything is on time", false]);
  assert.equal(cards({ delayed: 1 })[3]!.note, "1 order moved to a later date");
  assert.deepEqual([cards({ overdue: 2, delayed: 1 })[3]!.note, cards({ overdue: 2 })[3]!.alert], ["Needs attention", true]);
});

test("only GreenFarm's own listings are stopped or opened here, a product at a time", () => {
  assert.equal(canStop({ seller: own, paused: false, status: "open" }), true);
  assert.equal(canStop({ seller: vendor, paused: false, status: "open" }), false);
  assert.equal(canStop({ seller: own, paused: false, status: "closed" }), false);
  assert.deepEqual([canReopen({ seller: own, paused: true }), canReopen({ seller: vendor, paused: true }), canReopen({ seller: null, paused: true })], [true, false, false]);
  const sizes = [{ productId: "a", size: 1 }, { productId: "b", size: 2 }, { productId: "a", size: 3 }];
  assert.deepEqual(byProduct(sizes).map(([id, list]) => [id, list.map(({ size }) => size)]), [["a", [1, 3]], ["b", [2]]]);
});
