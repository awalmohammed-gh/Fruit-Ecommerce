/**
 * The finance rules in force. Module: finance.
 * Read afresh each time (one lookup by _id), so a change by the Super Admin reaches the next cart, quote and order
 * straight away. Used by deliveryFees.ts (tax), checkout.ts and commission.ts (what an order carries) and
 * sellerEarnings.ts (when money is ready). Written by controllers/financeController.ts.
 */
import type { ClientSession } from 'mongoose';
import FinanceSettings, { FINANCE_START, type FinanceValues } from '../models/FinanceSettings.js';

export async function financeSettings(session: ClientSession | null = null): Promise<FinanceValues> {
  const saved = await FinanceSettings.findById('finance').select('-history').session(session).lean();
  if (!saved) return { ...FINANCE_START };
  const { taxEnabled, taxRate, riderShare, commissionStartsAt, payoutsOpen, paystackPayouts, holdDays } = saved;
  return { taxEnabled, taxRate, riderShare, commissionStartsAt: commissionStartsAt ?? null, payoutsOpen, paystackPayouts: paystackPayouts ?? false, holdDays };
}

/** The tax percentage charged now: 0 while tax is off. */
export const taxPercent = (settings: Pick<FinanceValues, 'taxEnabled' | 'taxRate'>) => (settings.taxEnabled ? settings.taxRate : 0);
/** Whether GreenFarm takes its percentage from an order placed at `at`. */
export const commissionOn = (settings: Pick<FinanceValues, 'commissionStartsAt'>, at = new Date()) =>
  !!settings.commissionStartsAt && settings.commissionStartsAt <= at;
