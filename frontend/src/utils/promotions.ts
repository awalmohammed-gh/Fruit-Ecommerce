/**
 * Promotion campaign helpers (Phase 10 step 5). Module: marketplace curation, shared by the admin Promotions page
 * and the storefront campaign page. Pure functions, no React or network, tested by tests/promotions.test.ts.
 * - campaignSlug: the address the server would derive from a name (the admin form previews it).
 * - localInput / fromLocalInput: between an ISO time and a <input type="datetime-local"> value in the browser's zone.
 * - endsText: "Ends today", "Ends tomorrow", "Ends in 5 days" or "Ends 18 Dec" for the storefront.
 * - formProblems: the form checks the server makes, so the admin sees them before saving (the server still decides).
 */

export interface CampaignForm {
  name: string;
  slug: string;
  startsAt: string;
  endsAt: string;
  placements: string[];
  mode: "products" | "category";
  products: string[];
  category: string;
  minDiscount: number;
}

/** "Harmattan Fruit Week!" -> "harmattan-fruit-week", at most 60 characters. */
export function campaignSlug(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
}

const pad = (value: number) => String(value).padStart(2, "0");

/** An ISO time as a datetime-local value ("2026-12-18T09:30") in the browser's time zone. */
export function localInput(iso: string) {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "";
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

/** A datetime-local value back to an ISO time ("" when empty or invalid). */
export function fromLocalInput(value: string) {
  const parsed = value ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : "";
}

const DAY_MS = 86_400_000;
const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();

/** How long a running campaign has left, in words, counted in calendar days. */
export function endsText(endsAt: string, now = new Date()) {
  const end = new Date(endsAt);
  const daysLeft = Math.round((startOfDay(end) - startOfDay(now)) / DAY_MS);
  if (daysLeft <= 0) return "Ends today";
  if (daysLeft === 1) return "Ends tomorrow";
  if (daysLeft <= 7) return `Ends in ${daysLeft} days`;
  return `Ends ${end.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

/** The problems the server would refuse, keyed by field, so the form can show them in place. */
export function formProblems(form: CampaignForm, limits: { days: number; minDiscount: { min: number; max: number } }, now = Date.now()) {
  const problems: Partial<Record<"name" | "slug" | "places" | "dates" | "contents", string>> = {};
  if (!form.name.trim()) problems.name = "Give the campaign a name";
  const slug = form.slug.trim() || campaignSlug(form.name);
  if (form.name.trim() && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) problems.slug = "Use lowercase letters, numbers and dashes";
  if (!form.placements.length) problems.places = "Choose at least one place for the banner";
  const start = Date.parse(form.startsAt);
  const end = Date.parse(form.endsAt);
  if (Number.isNaN(start) || Number.isNaN(end)) problems.dates = "Choose when the campaign starts and ends";
  else if (end <= start) problems.dates = "The campaign must end after it starts";
  else if (end <= now) problems.dates = "Choose an end date in the future";
  else if (end - start > limits.days * DAY_MS) problems.dates = `A campaign can run for at most ${limits.days} days`;
  if (form.mode === "products" && !form.products.length) problems.contents = "Add at least one product";
  if (form.mode === "category") {
    const { min, max } = limits.minDiscount;
    if (!form.category) problems.contents = "Choose a category";
    else if (!Number.isInteger(form.minDiscount) || form.minDiscount < min || form.minDiscount > max) {
      problems.contents = `The smallest discount must be a whole number from ${min} to ${max} percent`;
    }
  }
  return problems;
}
