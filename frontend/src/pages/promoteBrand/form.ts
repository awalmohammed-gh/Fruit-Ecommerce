/**
 * The answers on the brand request page and what is wrong with them, one step at a time. Module: promoteBrand.
 * Used by PromoteBrand.tsx and its steps. The server checks everything again (backend/services/brandAdverts.ts).
 */
import type { BrandOptions, PackageKey } from "../../frontApisRoute/brands";
import { fullDuring, moment, startOf } from "../../utils/brandTimes.ts";
import { formatBytes } from "../../utils/uploadRules.ts";

export interface Answers {
  /** "unsure": GreenFarm chooses. "yes": GreenFarm makes the picture. */
  package: PackageKey | "unsure" | ""; design: "no" | "yes"; day: string; time: string;
  company: string; contactName: string; phone: string; email: string; website: string; message: string; fax: string;
}
export type Key = keyof Answers;
export interface Pictures { wide: File | null; phone: File | null }
export type Problems = Partial<Record<Key | "picture", string>>;
export const EMPTY: Answers = { package: "", design: "no", day: "", time: "08:00", company: "", contactName: "", phone: "", email: "", website: "", message: "", fax: "" };
export const STEPS = ["Picture", "Details"] as const;
/** Where the plan is chosen, before this form (pages/promote/Plans.tsx). */
export const PLANS = "/promote?for=brand";

const CHOICES: readonly string[] = ["starter", "standard", "premium", "full", "unsure"] satisfies Answers["package"][];
/** What is already known when the form opens: the package from the address, if it is one, the name tried before, and the answers given before the plan was changed. */
export const firstAnswers = (chosen: string | null, company: string, before: Answers = EMPTY): Answers =>
  ({ ...before, company, package: chosen && CHOICES.includes(chosen) ? chosen as Answers["package"] : "" });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const packageOf = (form: Answers, options: BrandOptions | null) => options?.packages.find((entry) => entry.key === form.package) ?? null;
/** The problems of one step (0: the picture, 1: the details), in the order of its boxes. maxBytes: what may be sent at once. */
export function problemsOf(step: number, form: Answers, pictures: Pictures, options: BrandOptions | null, maxBytes = Infinity, now = Date.now()): Problems {
  const found: Problems = {};
  if (step === 0) {
    if (form.design === "no" && !pictures.wide && !pictures.phone) found.picture = "Add at least one picture, or let us design it for you";
    else if ((pictures.wide?.size ?? 0) + (pictures.phone?.size ?? 0) > maxBytes) found.picture = `Your two pictures are too big together. Use at most ${formatBytes(maxBytes)} for both, or send only one: we fit it to both sizes.`;
    if (!form.message.trim()) found.message = "Tell us what you want to promote";
  }
  if (step === 1) {
    const pack = packageOf(form, options), lead = options?.leadDays ?? 2, ahead = options?.aheadDays ?? 365;
    const start = startOf(form.day, form.time), at = Date.parse(`${start}:00Z`);
    if (!form.day) found.day = "Choose the day it starts";
    else if (!form.time) found.time = "Choose the time it starts";
    else if (at < now + lead * 86_400_000) found.day = `The earliest start is ${moment(new Date(now + lead * 86_400_000))}. We need this time to check your picture and receive your payment.`;
    else if (at > now + ahead * 86_400_000) found.day = "Choose a start within one year";
    else if (pack) {
      const full = fullDuring(pack.full, start, pack.days);
      if (full) found.day = `This plan is full from ${moment(full.from)} to ${moment(full.to)}. Choose another start or another plan.`;
    }
    const digits = form.phone.replace(/\D/g, "").length;
    if (!form.company.trim()) found.company = "Enter your company or brand name";
    if (!form.contactName.trim()) found.contactName = "Enter your name";
    if (!/^[+\d\s().-]+$/.test(form.phone.trim()) || digits < 7 || digits > 15) found.phone = "Enter a valid phone number";
    if (!EMAIL.test(form.email.trim())) found.email = "Enter a valid email address";
  }
  return found;
}
/** "goldenoil.com" is what people type; the server wants the full address. */
export const webAddress = (value: string) => { const text = value.trim(); return !text || /^https:\/\//i.test(text) ? text : `https://${text.replace(/^http:\/\//i, "")}`; };
