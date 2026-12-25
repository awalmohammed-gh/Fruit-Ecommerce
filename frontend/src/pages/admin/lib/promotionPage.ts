/**
 * The rules of the admin Promotions page, without React (tests/promotion-page.test.ts). Module: pages/admin/lib.
 * - filtersFrom, isFiltered: the list's search and filters, kept in the address.
 * - runText, progress: how long a campaign has run and has left; lengthText, endAfter: how long one is planned for.
 * - openRate: how many who saw the banner opened it.
 * - STEPS, firstProblemStep, stepFrom: the four steps of the campaign form, and which one to show.
 */
import type { CampaignPlace, CampaignQuery, CampaignState } from "../../../frontApisRoute/promotions";

const DAY_MS = 86_400_000;

interface Option<T extends string> { value: T; label: string }
export const STATUS_OPTIONS: Option<CampaignQuery["status"]>[] = [
  { value: "", label: "All statuses" }, { value: "running", label: "Active" }, { value: "scheduled", label: "Scheduled" }, { value: "draft", label: "Draft" }, { value: "ended", label: "Ended" },
];
export const PLACE_OPTIONS: Option<CampaignQuery["placement"]>[] = [{ value: "", label: "All placements" }, { value: "home", label: "Home page" }, { value: "deals", label: "Deals page" }];
export const RANGE_OPTIONS: Option<CampaignQuery["range"]>[] = [{ value: "", label: "All time" }, { value: "past30", label: "Last 30 days" }, { value: "past90", label: "Last 90 days" }, { value: "next30", label: "Next 30 days" }];
export const SORT_OPTIONS: Option<CampaignQuery["sort"]>[] = [{ value: "", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "views", label: "Most seen" }, { value: "name", label: "Name, A to Z" }];

export const PLACE_NAMES: Record<CampaignPlace, string> = { home: "Home page", deals: "Deals page" };
export const STATE_NAMES: Record<CampaignState, string> = { running: "Active", scheduled: "Scheduled", draft: "Draft", ended: "Ended" };

const oneOf = <T extends string>(value: string | null, options: Option<T>[]) => options.find((option) => option.value === value)?.value ?? ("" as T);

/** The list's filters, read from the address, so a filtered list survives a refresh. A value nobody offers is ignored. */
export function filtersFrom(params: URLSearchParams): CampaignQuery {
  const page = Number(params.get("page"));
  return {
    q: (params.get("q") ?? "").trim().slice(0, 100), status: oneOf(params.get("status"), STATUS_OPTIONS), placement: oneOf(params.get("placement"), PLACE_OPTIONS),
    range: oneOf(params.get("range"), RANGE_OPTIONS), sort: oneOf(params.get("sort"), SORT_OPTIONS), page: Number.isSafeInteger(page) && page > 1 ? page : 1,
  };
}
/** Whether something narrows the list (its order doesn't). */
export const isFiltered = ({ q, status, placement, range }: CampaignQuery) => Boolean(q || status || placement || range);

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;
/** "3 days left", "Starts in 5 days", or nothing for a draft or an ended campaign. */
export function runText({ state, startsAt, endsAt }: { state: CampaignState; startsAt: string; endsAt: string }, now = Date.now()) {
  if (state === "running") {
    const left = Math.ceil((Date.parse(endsAt) - now) / DAY_MS);
    return left <= 1 ? "Last day" : `${days(left)} left`;
  }
  if (state === "scheduled") {
    const wait = Math.ceil((Date.parse(startsAt) - now) / DAY_MS);
    return wait <= 1 ? "Starts within a day" : `Starts in ${days(wait)}`;
  }
  return "";
}
/** How much of its time a running campaign has used, 0 to 100. */
export function progress({ startsAt, endsAt }: { startsAt: string; endsAt: string }, now = Date.now()) {
  const start = Date.parse(startsAt), whole = Date.parse(endsAt) - start;
  return whole > 0 ? Math.round(Math.min(1, Math.max(0, (now - start) / whole)) * 100) : 0;
}
/** "7 days", "1 day and 6 hours" or "5 hours": how long a campaign is planned for; "" when the dates make no sense. */
export function lengthText(startsAt: string, endsAt: string) {
  const hours = Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 3_600_000);
  if (!(hours > 0)) return "";
  const whole = Math.floor(hours / 24), rest = hours % 24, restText = `${rest} ${rest === 1 ? "hour" : "hours"}`;
  return !whole ? restText : rest ? `${days(whole)} and ${restText}` : days(whole);
}
/** The end, this many days after the start. "" when there is no start. */
export const endAfter = (startsAt: string, count: number) => (startsAt ? new Date(Date.parse(startsAt) + count * DAY_MS).toISOString() : "");

/** "4.2%" of the people who saw the banner opened it; null before anyone saw it. */
export const openRate = ({ views, clicks }: { views: number; clicks: number }) => (views ? `${Math.round((clicks / views) * 1000) / 10}%` : null);

/* ---------- The form's four steps ---------- */
export type StepNumber = 1 | 2 | 3 | 4;
export type Problem = "name" | "slug" | "places" | "dates" | "contents";
export const STEPS: { number: StepNumber; title: string; text: string; problems: Problem[] }[] = [
  { number: 1, title: "Campaign details", text: "Name, note and placement", problems: ["name", "slug", "places"] },
  { number: 2, title: "Discounted products", text: "What the campaign holds", problems: ["contents"] },
  { number: 3, title: "Banner and schedule", text: "Picture, words and dates", problems: ["dates"] },
  { number: 4, title: "Publish and track", text: "Go live and see results", problems: [] },
];
/** The first step that still needs something, given the form's problems; null when all is ready. */
export const firstProblemStep = (problems: Partial<Record<Problem, string>>) => STEPS.find((step) => step.problems.some((key) => problems[key]))?.number ?? null;
/** The step in the address, or where someone wants to be: results for a published campaign, the start for a draft. */
export function stepFrom(value: string | null, published: boolean): StepNumber {
  return STEPS.find((step) => String(step.number) === value)?.number ?? (published ? 4 : 1);
}
