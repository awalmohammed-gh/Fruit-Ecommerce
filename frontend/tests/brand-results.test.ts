/** A brand's results in plain words, and one row for every day (utils/brandResults.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { bestDay, everyDay, progress, verdict } from "../src/utils/brandResults.ts";

const results = (days: [string, number, number][]) => ({
  days: days.map(([day, views, clicks]) => ({ day, views, clicks })), places: [],
  total: { views: days.reduce((sum, [, views]) => sum + views, 0), clicks: days.reduce((sum, [,, clicks]) => sum + clicks, 0) },
});
const week = { startsAt: "2027-01-05T08:00:00Z", endsAt: "2027-01-12T08:00:00Z" };

test("every day has a row, also a quiet one, until today", () => {
  const days = everyDay({ ...week, asOf: "2027-01-08T10:00:00Z", results: results([["2027-01-05", 40, 1], ["2027-01-07", 90, 3]]) });
  assert.deepEqual(days.map((day) => [day.weekday, day.date, day.views, day.clicks, day.today]), [["Tue", "5 Jan", 40, 1, false], ["Wed", "6 Jan", 0, 0, false], ["Thu", "7 Jan", 90, 3, false], ["Fri", "8 Jan", 0, 0, true]]);
  assert.equal(bestDay(days)!.name, "Thursday 7 January");
  assert.equal(bestDay(everyDay({ ...week, asOf: "2027-01-05T09:00:00Z", results: results([]) })), null);
});

test("it stops at the end, starts empty, and never loses a counted day", () => {
  const over = { asOf: "2027-02-01T00:00:00Z", results: results([["2027-01-05", 1, 0]]) };
  assert.equal(everyDay({ ...week, ...over }).length, 8, "from 8:00 to 8:00 a week later touches eight dates");
  assert.equal(everyDay({ ...week, ...over, asOf: "2027-01-12T09:00:00Z" }).at(-1)!.today, false, "its last day is over an hour after the end");
  assert.equal(everyDay({ startsAt: "2027-01-05T00:00:00Z", endsAt: "2027-01-12T00:00:00Z", ...over }).length, 7);
  assert.deepEqual(everyDay({ ...week, asOf: "2027-01-01T00:00:00Z", results: results([]) }), []);
  // Taken back to draft and given a later start after it had run.
  const moved = everyDay({ startsAt: "2027-01-10T00:00:00Z", endsAt: "2027-01-12T00:00:00Z", asOf: "2027-01-10T09:00:00Z", results: results([["2027-01-08", 7, 0]]) });
  assert.deepEqual(moved.map(({ key, views }) => [key, views]), [["2027-01-08", 7], ["2027-01-09", 0], ["2027-01-10", 0]]);
});

test("which day it is and how many are left", () => {
  const at = (asOf: string) => { const { day, total, left } = progress({ ...week, asOf }); return [day, total, left]; };
  assert.deepEqual([at("2027-01-01T00:00:00Z"), at("2027-01-05T08:00:00Z"), at("2027-01-08T10:00:00Z"), at("2027-01-12T07:00:00Z"), at("2027-03-01T00:00:00Z")], [[0, 7, 7], [1, 7, 7], [4, 7, 4], [7, 7, 1], [7, 7, 0]]);
});

test("the words say only what was counted", () => {
  const say = (state: "running" | "ended", views: number, clicks: number) => verdict({ state, results: { days: [], places: [], total: { views, clicks } } });
  assert.equal(say("running", 1240, 31), "Shoppers have seen your advert 1,240 times and opened it 31 times. That is about 1 in every 40.");
  assert.equal(say("ended", 1, 1), "Shoppers saw your advert 1 time and opened it 1 time.");
  assert.equal(say("running", 5, 0), "Shoppers have seen your advert 5 times. Nobody has opened it yet.");
  assert.match(say("running", 0, 0), /Nobody has been counted yet/);
});
