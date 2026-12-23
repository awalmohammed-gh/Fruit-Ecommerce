/**
 * Days, times and prices of brand adverts, shared by the public request page (pages/PromoteBrand.tsx) and the admin's
 * brand pages. Module: utils; tested in tests/brand-times.test.ts. The server works everything out again
 * (backend/services/brandSettings.ts).
 * All times are Accra time, which is UTC all year: they are read and written as UTC, never in the reader's own zone.
 */
const DAY = 86_400_000;
export interface FullTime { from: string; to: string }

const formatter = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
const dayFormat = formatter({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
const timeFormat = formatter({ hour: "numeric", minute: "2-digit", hour12: true });
/** "Tue, 5 Jan 2027, 8:00 am" */
export function moment(iso: string | Date) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "?" : `${dayFormat.format(at)}, ${timeFormat.format(at).replace(/\s/g, "\u00a0").toLowerCase()}`;
}
/** A date box and a time box as one start, "2027-01-05T08:00", or "" while one is missing. */
export const startOf = (day: string, time: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && /^\d{2}:\d{2}/.test(time) ? `${day}T${time.slice(0, 5)}` : "";
/** The exact end: that many whole days after the start. Null while either is missing. */
export function endOf(start: string, days: number) {
  const at = start ? Date.parse(`${start}:00Z`) : NaN;
  return Number.isNaN(at) || !Number.isInteger(days) || days < 1 ? null : new Date(at + days * DAY);
}
/** How many days an advert runs, from its two moments. */
export const daysBetween = (from: string, to: string) => Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / DAY));
/** The date so many days from now, as a date box writes it. */
export const dayFromNow = (days: number, now = Date.now()) => new Date(now + days * DAY).toISOString().slice(0, 10);

/** What a package costs, with GreenFarm's design if it is asked for; null while one of the two has no price. */
export const priceOf = (price: number | null, design: boolean, designFee: number | null) =>
  price && (!design || designFee) ? Math.round((price + (design ? designFee! : 0)) * 100) / 100 : null;
/** "GH₵350" or "GH₵213.50". */
export const cedis = (value: number) => `GH₵${value.toLocaleString("en-GH", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** The first stretch in which the place is full during these days, if any. */
export function fullDuring(full: FullTime[], start: string, days: number) {
  const end = endOf(start, days), from = Date.parse(`${start}:00Z`);
  return end ? full.find((span) => Date.parse(span.from) < end.getTime() && Date.parse(span.to) > from) : undefined;
}
