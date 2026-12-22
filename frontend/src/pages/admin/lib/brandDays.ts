/**
 * Whole days of brand campaigns and their payments. The server keeps them in Accra time (UTC all year), so the day is
 * read from the text itself ("2026-12-24T23:59:59.999Z") and never moved by the reader's own time zone.
 */
import { date } from "./format";

export const day = (iso: string) => date(`${iso.slice(0, 10)}T12:00:00`);
export const campaignDays = ({ startsAt, endsAt }: { startsAt: string; endsAt: string }) =>
  startsAt.slice(0, 10) === endsAt.slice(0, 10) ? day(startsAt) : `${day(startsAt)} to ${day(endsAt)}`;
/** Today in Accra, as a date box writes it. */
export const today = () => new Date().toISOString().slice(0, 10);
