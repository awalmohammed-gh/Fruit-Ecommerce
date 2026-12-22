/** Counting a brand advert's views and clicks (utils/brandCounts.ts) and the results chart (admin/lib/advertResults.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { clicksPer100, resultColumns } from "../src/pages/admin/lib/advertResults.ts";

test("quiet days are filled in, and a long advert is shown by week", () => {
  const short = resultColumns([{ day: "2026-12-30", views: 4, clicks: 1 }, { day: "2027-01-02", views: 6, clicks: 0 }]);
  assert.deepEqual(short.map(({ label, views, clicks }) => [label, views, clicks]), [["30 Dec", 4, 1], ["31 Dec", 0, 0], ["1 Jan", 0, 0], ["2 Jan", 6, 0]]);
  assert.equal(short[0]!.detail, "Wednesday 30 December");
  const long = resultColumns([{ day: "2026-01-01", views: 1, clicks: 0 }, { day: "2026-01-08", views: 2, clicks: 1 }, { day: "2026-02-05", views: 3, clicks: 0 }]);
  assert.deepEqual(long.map(({ views }) => views), [1, 2, 0, 0, 0, 3]);
  assert.deepEqual([long[0]!.detail, long.at(-1)!.detail], ["1 Jan to 7 Jan", "Thursday 5 February"]);
  assert.deepEqual(resultColumns([]), []);
});

test("clicks for every 100 views", () => {
  assert.deepEqual([clicksPer100({ views: 0, clicks: 0 }), clicksPer100({ views: 400, clicks: 10 }), clicksPer100({ views: 3, clicks: 1 })], ["0", "2.5", "33.3"]);
});
