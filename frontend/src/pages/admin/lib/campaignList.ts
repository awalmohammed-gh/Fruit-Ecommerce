/**
 * Finding campaigns in the list of the admin Brand Advertising page: by state, by when they were added and by name.
 * Module: pages/admin/lib. Pure functions, no requests. Used by pages/admin/brands/CampaignsTab.tsx.
 * Tests: frontend/tests/brand-stats.test.ts.
 */
import type { Campaign, CampaignState } from "../../../frontApisRoute/brands";

/** The buttons above the list and the states each one shows. Drafts and paused adverts are under All. */
export const STATE_FILTERS = [
  { value: "submitted", label: "To approve", states: ["submitted"] },
  { value: "awaiting-payment", label: "To be paid", states: ["awaiting-payment", "unpaid"] },
  { value: "scheduled", label: "Scheduled", states: ["scheduled"] },
  { value: "running", label: "Running", states: ["running"] },
  { value: "ended", label: "Ended", states: ["ended"] },
  { value: "cancelled", label: "Cancelled", states: ["cancelled"] },
] as const satisfies { value: string; label: string; states: CampaignState[] }[];
export type StateFilter = (typeof STATE_FILTERS)[number]["value"];

/** "" shows every state. */
export function inState(campaigns: Campaign[], filter: StateFilter | "") {
  const states: readonly CampaignState[] | undefined = STATE_FILTERS.find(({ value }) => value === filter)?.states;
  return states ? campaigns.filter(({ state }) => states.includes(state)) : campaigns;
}

/** Campaigns added in the last so many days (0: any time) with this text in their own name or the brand's. */
export function findCampaigns(campaigns: Campaign[], days: number, text: string, now: number) {
  const words = text.trim().toLowerCase(), since = days ? now - days * 24 * 60 * 60 * 1000 : 0;
  return campaigns.filter(({ name, brand, createdAt }) => Date.parse(createdAt) >= since && `${name} ${brand.name}`.toLowerCase().includes(words));
}
