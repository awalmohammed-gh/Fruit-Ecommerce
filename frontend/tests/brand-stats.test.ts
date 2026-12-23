/** The figures and the list filters of the admin Brand Advertising page (src/pages/admin/lib). Pure functions, no browser. */
import test from "node:test";
import assert from "node:assert/strict";
import { brandStats } from "../src/pages/admin/lib/brandStats.ts";
import { findCampaigns, inState } from "../src/pages/admin/lib/campaignList.ts";
import type { Campaign, CampaignState, Enquiry } from "../src/frontApisRoute/brands.ts";

const DAY = 86_400_000, NOW = Date.parse("2026-12-23T12:00:00Z");
const day = (days: number) => new Date(NOW + days * DAY).toISOString();

/** A campaign added `added` days ago. paid: the amount and how many days ago the money came. */
const campaign = ({ name = "Oil", brand = "Golden", state = "running", added = 1, ends = 20, paid }: { name?: string; brand?: string; state?: CampaignState; added?: number; ends?: number; paid?: [number, number] } = {}) => ({
  name, brand: { _id: "b", name: brand }, state, createdAt: day(-added), endsAt: day(ends), ...(paid && { payment: { amount: paid[0], receivedOn: day(-paid[1]) } }),
}) as Campaign;
const request = (status: Enquiry["status"]) => ({ status }) as Enquiry;

test("revenue: money received in the last 30 days beside the 30 before, deleted adverts too", () => {
  const rows = [campaign({ paid: [300, 2] }), campaign({ paid: [150.5, 10] }), campaign({ paid: [400, 45] }), campaign({ paid: [999, 70] }), campaign()];
  const { revenue } = brandStats(rows, [campaign({ paid: [100, 5] })], [], NOW);
  assert.deepEqual([revenue!.now, revenue!.before], [550.5, 400]);
  assert.equal(revenue!.line.length, 30);
  assert.deepEqual([revenue!.line[0], revenue!.line[19], revenue!.line.at(-1)], [0, 150.5, 550.5], "the line adds up to the same amount");
});

test("revenue isn't guessed when a list is missing or full", () => {
  assert.equal(brandStats([campaign({ paid: [300, 2] })], null, [], NOW).revenue, null);
  assert.equal(brandStats(Array.from({ length: 300 }, () => campaign()), [], [], NOW).revenue, null);
});

test("running, scheduled, waiting for GreenFarm, and ending within three days", () => {
  const rows = [campaign({ ends: 2 }), campaign({ ends: 10 }), campaign({ state: "scheduled", ends: 1 }), campaign({ state: "submitted" }), campaign({ state: "ended", ends: -1 })];
  const stats = brandStats(rows, [], [request("new"), request("contacted"), request("approved"), request("closed")], NOW);
  assert.deepEqual([stats.running, stats.scheduled, stats.pending, stats.expiring], [2, 1, { requests: 2, campaigns: 1 }, 1]);
});

test("the list: by state, by when it was added, and by campaign or brand name", () => {
  const rows = [campaign({ name: "Easter oil", added: 40 }), campaign({ name: "Rice week", brand: "Goldfield", state: "unpaid" }), campaign({ name: "Milk", brand: "Fresh", state: "paused" })];
  const names = (list: Campaign[]) => list.map(({ name }) => name);
  assert.deepEqual(names(inState(rows, "")), ["Easter oil", "Rice week", "Milk"], "All shows paused adverts too");
  assert.deepEqual(names(inState(rows, "awaiting-payment")), ["Rice week"], "not paid in time still has to be paid");
  assert.deepEqual(names(findCampaigns(rows, 30, "", NOW)), ["Rice week", "Milk"]);
  assert.deepEqual(names(findCampaigns(rows, 0, " GOLD ", NOW)), ["Easter oil", "Rice week"]);
});
