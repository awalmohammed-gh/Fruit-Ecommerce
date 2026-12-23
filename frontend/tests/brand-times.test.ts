import assert from "node:assert/strict";
import { test } from "node:test";
import { cedis, dayFromNow, daysBetween, endOf, fullDuring, moment, priceOf, startOf } from "../src/utils/brandTimes.ts";

test("a start and a number of days give the exact end, in Accra time", () => {
  const start = startOf("2027-01-05", "08:00");
  assert.equal(start, "2027-01-05T08:00");
  assert.equal(endOf(start, 7)!.toISOString(), "2027-01-12T08:00:00.000Z");
  assert.equal(moment(endOf(start, 7)!), "Tue, 12 Jan 2027, 8:00\u00a0am");
  assert.equal(moment("2027-01-05T14:30:00.000Z"), "Tue, 5 Jan 2027, 2:30\u00a0pm");
  assert.deepEqual([startOf("", "08:00"), startOf("2027-01-05", ""), endOf("", 7), endOf(start, 0), endOf(start, 1.5), endOf(start, NaN)], ["", "", null, null, null, null]);
  assert.equal(daysBetween("2027-01-05T00:00:00.000Z", "2027-01-14T23:59:59.999Z"), 10, "adverts saved with whole days before");
  assert.equal(dayFromNow(3, Date.parse("2026-12-30T10:00:00Z")), "2027-01-02");
});
test("prices", () => {
  assert.deepEqual([priceOf(200, false, null), priceOf(200, true, 13.5), priceOf(null, false, 50), priceOf(200, true, null)], [200, 213.5, null, null], "a design without a fee has no price yet");
  assert.deepEqual([cedis(213.5), cedis(1400)], ["GH₵213.50", "GH₵1,400"]);
});
test("a place that is full during the days is found; touching at the edge is fine", () => {
  const full = [{ from: "2027-01-10T08:00:00.000Z", to: "2027-01-12T08:00:00.000Z" }];
  assert.equal(fullDuring(full, "2027-01-05T08:00", 7), full[0]);
  assert.equal(fullDuring(full, "2027-01-05T08:00", 5), undefined);
  assert.equal(fullDuring(full, "2027-01-12T08:00", 3), undefined);
});
