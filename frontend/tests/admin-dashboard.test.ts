/** The admin dashboard's small rules (src/pages/admin/lib/dashboard.ts) and its one-line activity rows (lib/auditLog.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuditEntry, PlatformOverview } from "../src/frontApisRoute/platformAdmin.ts";
import { auditAbout } from "../src/pages/admin/lib/auditLog.ts";
import { changeOf, periodFrom, periodRange, trendPaths, urgentItems } from "../src/pages/admin/lib/dashboard.ts";

test("the period in the address is used only when it is on offer", () => {
  assert.deepEqual(["7", "365", "31", "", null, "abc"].map(periodFrom), [7, 365, 30, 30, 30, 30]);
});

test("the dates of the period, with the first year only when it is another one", () => {
  assert.equal(periodRange(30, new Date("2026-12-23T10:00:00Z")), "23 Nov – 23 Dec 2026");
  assert.equal(periodRange(30, new Date("2027-01-10T10:00:00Z")), "11 Dec 2026 – 10 Jan 2027");
});

test("a change against the period before", () => {
  assert.deepEqual([changeOf(150, 100), changeOf(50, 100), changeOf(0, 0), changeOf(5, 0), changeOf(0, 5)], [50, -50, 0, null, -100]);
});

test("the Action Center lists only what the operator may see", () => {
  const delivery = { waiting: 7, failedWaiting: 2 }, sellers = { pendingApplications: 3 };
  const all = urgentItems({ delivery, sellers } as PlatformOverview, 12);
  assert.deepEqual(all.map(({ key, count }) => [key, count]), [["waiting", 7], ["stock", 12], ["applications", 3], ["failed", 2]]);
  assert.deepEqual(urgentItems({ delivery } as PlatformOverview, null).map(({ key }) => key), ["waiting", "failed"]);
  assert.deepEqual(urgentItems(undefined, null), []);
  assert.deepEqual(urgentItems(undefined, 0), [{ key: "stock", count: 0 }], "none waiting is an answer too");
});

test("a trend line stays inside its box, and an empty one lies flat", () => {
  const { line, area } = trendPaths([0, 10, 5]);
  assert.match(line, /^M0 26C.* 50 4C.* 100 15$/);
  assert.ok(area.startsWith(line) && area.endsWith("L100 30L0 30Z"));
  assert.doesNotMatch(trendPaths([0, 0, 0]).line, /NaN/);
  assert.match(trendPaths([4, 4]).line, /^M0 24C.* 100 24$/);
});

test("an activity row says what it was about", () => {
  const entry = (fields: object) => auditAbout({ key: "k", at: "", actor: "a", action: "x", kind: "operations", ...fields } as AuditEntry);
  assert.equal(entry({ order: { _id: "1", number: "AB12" } }), "Order #AB12");
  assert.equal(entry({ seller: { name: "Ama Farm" }, product: { name: "Yam" } }), "Yam");
  assert.equal(entry({ subject: { kind: "customer", id: "1", label: "Ama" } }), "A customer account", "no customer's name");
  assert.equal(entry({}), "Store");
});
