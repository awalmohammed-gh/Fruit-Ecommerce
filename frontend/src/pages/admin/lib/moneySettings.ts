/**
 * The rules behind the Tax & money settings form. Module: pages/admin/lib. Pure functions, no requests.
 * The form keeps numbers as typed; readForm turns them into the rules the server wants, or null while something is wrong.
 * The server checks everything again (PUT /admin/finance/settings).
 * Used by pages/admin/finance/settings/. Tests: frontend/tests/money-settings.test.ts.
 */
import type { FinanceRules, FinanceSettings } from "../../../frontApisRoute/finance";
import { readPercent } from "../../../utils/commission.ts";

export const MOST_TAX = 50, MOST_WAITING_DAYS = 60;

export interface MoneyForm {
  taxEnabled: boolean; tax: string; rider: string;
  /** Whether GreenFarm keeps a percentage, and from which day ("YYYY-MM-DD", "" until one is chosen). */
  percentages: boolean; start: string;
  payoutsOpen: boolean; paystackPayouts: boolean; hold: string;
}

const dayOf = (value: string | null) => value?.slice(0, 10) ?? "";

/** The saved settings as the form shows them. */
export const formOf = (saved: FinanceSettings): MoneyForm => ({
  taxEnabled: saved.taxEnabled, tax: String(saved.taxRate), rider: String(saved.riderShare),
  percentages: !!saved.commissionStartsAt, start: dayOf(saved.commissionStartsAt),
  payoutsOpen: saved.payoutsOpen, paystackPayouts: saved.paystackPayouts, hold: String(saved.holdDays),
});

/** What the form says now. A number that can't be used is null; `rules` is null until everything can be saved. */
export function readForm(form: MoneyForm, saved: FinanceSettings) {
  const taxRate = readPercent(form.tax, MOST_TAX), riderShare = readPercent(form.rider, 100);
  const holdDays = /^\d{1,2}$/.test(form.hold.trim()) && Number(form.hold) <= MOST_WAITING_DAYS ? Number(form.hold) : null;
  const start = form.percentages ? form.start : "";
  const newStart = start !== dayOf(saved.commissionStartsAt);
  const startWrong = form.percentages && (!start || (newStart && start < saved.earliestStart));
  const rules: FinanceRules | null = taxRate === null || riderShare === null || holdDays === null || startWrong ? null
    : { taxEnabled: form.taxEnabled, taxRate, riderShare, commissionStartsAt: start || null, payoutsOpen: form.payoutsOpen, paystackPayouts: form.paystackPayouts, holdDays };
  const changed = newStart || form.taxEnabled !== saved.taxEnabled || taxRate !== saved.taxRate || riderShare !== saved.riderShare
    || form.payoutsOpen !== saved.payoutsOpen || form.paystackPayouts !== saved.paystackPayouts || holdDays !== saved.holdDays;
  return { taxRate, riderShare, holdDays, start, newStart, startWrong, rules, changed };
}

/** A delivery fee split between the rider and GreenFarm, to the pesewa; the two always add up to the fee. */
export function shareFee(fee: number, riderShare: number) {
  const pesewas = Math.round(fee * 100), rider = Math.round((pesewas * riderShare) / 100);
  return { rider: rider / 100, greenfarm: (pesewas - rider) / 100 };
}
