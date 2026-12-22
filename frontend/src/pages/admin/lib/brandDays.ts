/**
 * Days and times of brand campaigns and their payments, as the admin's lists show them. Module: pages/admin/lib.
 * Accra time (UTC all year), never moved by the reader's own time zone: see utils/brandTimes.ts.
 */
import { moment } from "../../../utils/brandTimes";
import { date } from "./format";

export const day = (iso: string) => date(`${iso.slice(0, 10)}T12:00:00`);
export const campaignDays = ({ startsAt, endsAt }: { startsAt: string; endsAt: string }) => `${moment(startsAt)} to ${moment(endsAt)}`;
/** Today in Accra, as a date box writes it. */
export const today = () => new Date().toISOString().slice(0, 10);
