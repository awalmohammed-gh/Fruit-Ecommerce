/**
 * The answers on the brand request page and what is wrong with them, one step at a time. Module: promoteBrand.
 * Used by PromoteBrand.tsx and its steps. The server checks everything again (backend/services/brandAdverts.ts).
 */
import type { BrandOptions, BrandPlace } from "../../frontApisRoute/brands";
import { fullDuring, moment, startOf } from "../../utils/brandTimes";

export interface Answers {
  place: BrandPlace | "unsure" | ""; budget: string; days: string; day: string; time: string;
  company: string; contactName: string; phone: string; email: string; website: string; message: string; fax: string;
}
export type Key = keyof Answers;
export type Problems = Partial<Record<Key, string>>;
export const EMPTY: Answers = { place: "", budget: "", days: "7", day: "", time: "08:00", company: "", contactName: "", phone: "", email: "", website: "", message: "", fax: "" };
export const STEPS = ["Where", "Days", "Details"] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The problems of one step (0, 1 or 2), in the order of its boxes. */
export function problemsOf(step: number, form: Answers, options: BrandOptions | null, now = Date.now()): Problems {
  const found: Problems = {};
  if (step === 0) {
    if (!form.place) found.place = "Choose one, or let us choose for you";
    if (form.place === "unsure" && !form.budget.trim()) found.budget = "Tell us about how much you want to spend";
  }
  if (step === 1) {
    const days = Number(form.days), maxDays = options?.maxDays ?? 366, lead = options?.leadDays ?? 2, ahead = options?.aheadDays ?? 365;
    const start = startOf(form.day, form.time), at = Date.parse(`${start}:00Z`);
    if (!Number.isInteger(days) || days < 1 || days > maxDays) found.days = `Enter from 1 to ${maxDays} days`;
    if (!form.day) found.day = "Choose the day it starts";
    else if (!form.time) found.time = "Choose the time it starts";
    else if (at < now + lead * 86_400_000) found.day = `The earliest start is ${moment(new Date(now + lead * 86_400_000))}. We need this time to check your picture and receive your payment.`;
    else if (at > now + ahead * 86_400_000) found.day = "Choose a start within one year";
    else if (!found.days) {
      const full = fullDuring(options?.places.find((entry) => entry.place === form.place)?.full ?? [], start, days);
      if (full) found.day = `This place is full from ${moment(full.from)} to ${moment(full.to)}. Choose other days or another place.`;
    }
  }
  if (step === 2) {
    const digits = form.phone.replace(/\D/g, "").length;
    if (!form.message.trim()) found.message = "Tell us what you want to promote";
    if (!form.company.trim()) found.company = "Enter your company or brand name";
    if (!form.contactName.trim()) found.contactName = "Enter your name";
    if (!/^[+\d\s().-]+$/.test(form.phone.trim()) || digits < 7 || digits > 15) found.phone = "Enter a valid phone number";
    if (!EMAIL.test(form.email.trim())) found.email = "Enter a valid email address";
  }
  return found;
}
/** "goldenoil.com" is what people type; the server wants the full address. */
export const webAddress = (value: string) => { const text = value.trim(); return !text || /^https:\/\//i.test(text) ? text : `https://${text.replace(/^http:\/\//i, "")}`; };
