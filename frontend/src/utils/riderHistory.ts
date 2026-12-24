/**
 * The rider's Delivery History page (pages/delivery/DeliveryHistory.tsx): its periods, filters and words.
 * Module: utils. No requests. Days are Ghana days (UTC), as on the server (backend/services/riderHistory.ts).
 * - PERIODS and periodRange: the period buttons, and the first and last day each one means.
 * - OUTCOMES: the list's filters, by the word after ?status= in the address.
 * - byDay: the listed deliveries under the day they ended, in the order they came.
 * - dayName, periodName: "Today", "Tuesday 22 December"; "1 Dec to 7 Dec 2026".
 * - minutesToDoor: how long a delivered order took from pickup to the customer.
 */
import type { PartnerDelivery } from "../frontApisRoute/delivery.ts";
import type { DeliveryStatus } from "../types/index.ts";

export const PERIODS = [
  { key: "", label: "All time" },
  { key: "today", label: "Today" },
  { key: "7-days", label: "7 days" },
  { key: "30-days", label: "30 days" },
  { key: "dates", label: "Dates" },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];
export const periodFrom = (word: string | null): PeriodKey => PERIODS.find(({ key }) => key === word)?.key ?? "";

export const OUTCOMES = [
  { status: "", label: "All" },
  { status: "Delivered", label: "Delivered" },
  { status: "Failed Delivery", label: "Failed" },
  { status: "Closed", label: "Not carried" },
] as const;
export type Outcome = (typeof OUTCOMES)[number]["status"];
export const outcomeFrom = (word: string | null): Outcome => OUTCOMES.find(({ status }) => status === word)?.status ?? "";

/** What happened, for a delivery that ended without a visit to the customer. */
export const CLOSED_NOTE: Partial<Record<DeliveryStatus, string>> = {
  Declined: "You declined this order.",
  Reassigned: "The office gave this order to another rider.",
  Cancelled: "This order was cancelled.",
};

const DAY = 86_400_000;
const dateOf = (at: number) => new Date(at).toISOString().slice(0, 10);

export interface DayRange { from?: string; to?: string }
/** The first and last day of a period; nothing for all time. Chosen dates the wrong way round are turned. */
export function periodRange(period: PeriodKey, chosen: DayRange, now = Date.now()): DayRange {
  if (period === "today") return { from: dateOf(now), to: dateOf(now) };
  if (period === "7-days") return { from: dateOf(now - 6 * DAY), to: dateOf(now) };
  if (period === "30-days") return { from: dateOf(now - 29 * DAY), to: dateOf(now) };
  if (period !== "dates") return {};
  const { from, to } = chosen;
  return from && to && from > to ? { from: to, to: from } : { ...(from && { from }), ...(to && { to }) };
}

const words = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
export function dayName(date: string, now = Date.now()) {
  if (date === dateOf(now)) return "Today";
  if (date === dateOf(now - DAY)) return "Yesterday";
  const thisYear = date.slice(0, 4) === dateOf(now).slice(0, 4);
  return words(date, { weekday: "long", day: "numeric", month: "long", ...(!thisYear && { year: "numeric" }) });
}
export function periodName({ from, to }: DayRange, now = Date.now()) {
  const long = (date: string) => words(date, { day: "numeric", month: "short", year: "numeric" });
  if (!from && !to) return "All time";
  if (from === to) return dayName(from!, now);
  if (!from) return `Until ${long(to!)}`;
  if (!to) return `Since ${long(from)}`;
  return `${from.slice(0, 4) === to.slice(0, 4) ? words(from, { day: "numeric", month: "short" }) : long(from)} to ${long(to)}`;
}

export function byDay(deliveries: PartnerDelivery[]) {
  const days = new Map<string, PartnerDelivery[]>();
  for (const delivery of deliveries) {
    const date = (delivery.completedAt ?? delivery.assignedAt).slice(0, 10);
    days.set(date, [...(days.get(date) ?? []), delivery]);
  }
  return [...days].map(([date, rows]) => ({ date, rows }));
}

/** Null when it wasn't delivered, or its pickup wasn't recorded. */
export function minutesToDoor({ status, completedAt, history }: Pick<PartnerDelivery, "status" | "completedAt" | "history">) {
  const pickedUp = history.findLast((step) => step.status === "Picked Up")?.at;
  if (status !== "Delivered" || !completedAt || !pickedUp) return null;
  return Math.max(1, Math.round((Date.parse(completedAt) - Date.parse(pickedUp)) / 60_000));
}
export const lengthWords = (minutes: number) => minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
