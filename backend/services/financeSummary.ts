/**
 * The weekly money summary for the Super Admin (security audit GF-05, 2026-12-25). Module: finance.
 * Run by the servers' 15-minute sweep (server.ts in production only, and serverless.ts), next to remindBoosts.
 *
 * Once a week, from Monday 00:00 (Ghana time is UTC), it emails the Super Admin (ADMIN_EMAIL) every payment to a seller
 * and every refund of the week before: who started it, who approved it, who finished it, and what still waits for
 * approval. A bell note says it was sent. Nothing is sent when email isn't set up, and nothing is changed.
 *
 * Sent once, however many servers run the sweep: the week is claimed first in `weekly_summaries`, whose _id is the
 * week; a second claim of the same week is refused by the database. When the email fails, the claim is taken back, so
 * the next sweep tries again.
 */
import mongoose, { type Types } from 'mongoose';
import Refund, { type RefundFields } from '../models/Refund.js';
import SellerPayout from '../models/SellerPayout.js';
import { sendEmail, type EmailSettings } from './email.js';
import { financeSummaryEmail } from './emailTemplates.js';
import { notifyAdmin } from './notifications.js';
import type { AppConfig } from '../types.js';

const DAY = 86_400_000;
/** At most this many lines of each kind; the email then says how many more there were. */
const MOST = 100;
const cedis = (amount: number) => `GH₵${amount.toFixed(2)}`;
const day = (date: Date) => date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Accra' });

let settings: { email: EmailSettings | null; to: string | null } = { email: null, to: null };
/** Called by createApp. */
export function useFinanceSummary(config: Pick<AppConfig, 'email' | 'admin'>) {
  settings = { email: config.email, to: config.admin?.email ?? null };
}

/** The Monday 00:00 UTC that starts the week `now` is in. */
export function weekStart(now: Date) {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(midnight - ((now.getUTCDay() + 6) % 7) * DAY);
}

const claims = () => mongoose.connection.collection<{ _id: string; at: Date }>('weekly_summaries');
const during = (from: Date, to: Date) => ({ $gte: from, $lt: to });

/** What happened to sellers' money from `from` to `to`, as lines a person reads. */
async function lines(from: Date, to: Date) {
  const range = during(from, to);
  const [payouts, refunds, payoutsWaiting, chargesWaiting] = await Promise.all([
    SellerPayout.find({ $or: [{ createdAt: range }, { approvedAt: range }, { finishedAt: range }] }).sort({ createdAt: 1 }).limit(MOST + 1)
      .populate<{ vendorId: { _id: Types.ObjectId; name: string } | null }>('vendorId', 'name').lean(),
    Refund.find({ $or: [{ createdAt: range }, { 'sellerCharge.at': range }] }).sort({ createdAt: 1 }).limit(MOST + 1).lean<(RefundFields & { createdAt: Date })[]>(),
    SellerPayout.countDocuments({ waitsForApproval: true }),
    Refund.countDocuments({ 'sellerCharge.state': 'waiting' }),
  ]);
  const paid = payouts.slice(0, MOST).map((payout) => {
    const steps = [`started by ${payout.startedBy}`,
      payout.approvedBy ? `approved by ${payout.approvedBy}` : payout.waitsForApproval ? 'STILL WAITS FOR APPROVAL' : 'no approval needed (Super Admin)',
      payout.finishedBy ? `${payout.status === 'paid' ? 'recorded as paid' : 'cancelled'} by ${payout.finishedBy}` : 'still being sent'];
    return `${day(payout.createdAt)}: ${cedis(payout.amount)} to ${payout.vendorId?.name ?? 'a seller'}${payout.via === 'paystack' ? ' through Paystack' : ''}, ${steps.join(', ')}.`;
  });
  const givenBack = refunds.slice(0, MOST).map((refund) => {
    const charge = refund.sellerCharge;
    const who = !charge ? (refund.paidBy === 'seller' ? 'charged to the seller at once' : 'paid by GreenFarm')
      : charge.state === 'waiting' ? `${cedis(charge.amount)} for the seller STILL WAITS FOR APPROVAL`
        : charge.state === 'approved' ? `${cedis(charge.amount)} charged to the seller, approved by ${charge.by}` : `GreenFarm pays instead of the seller, decided by ${charge.by}`;
    return `${day(refund.createdAt)}: ${cedis(refund.total)} for order #${refund.number}, recorded by ${refund.by}, ${who}.`;
  });
  const more = (rows: unknown[]) => rows.length > MOST ? ['More than this happened: see the audit log for the rest.'] : [];
  return {
    payouts: [...paid, ...more(payouts)], refunds: [...givenBack, ...more(refunds)],
    waiting: { payouts: payoutsWaiting, refunds: chargesWaiting },
  };
}

/** Sends last week's summary if it hasn't gone yet. Safe to run often and in several places at once. Returns 1 when sent. */
export async function sendFinanceSummary(now = new Date()) {
  const { email, to } = settings;
  if (!email || !to) return 0;
  const end = weekStart(now), start = new Date(end.getTime() - 7 * DAY), week = `finance-${start.toISOString().slice(0, 10)}`;
  try {
    await claims().insertOne({ _id: week, at: now });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return 0; // already sent, or being sent by another server
    throw error;
  }
  const period = `${day(start)} to ${day(new Date(end.getTime() - DAY))}`;
  let found: Awaited<ReturnType<typeof lines>>;
  try {
    found = await lines(start, end);
    await sendEmail(email, financeSummaryEmail({ to, period, ...found }));
  } catch (error) {
    await claims().deleteOne({ _id: week }).catch(() => undefined);
    throw error;
  }
  // The email went: a failing bell note must not send it again.
  const waits = found.waiting.payouts + found.waiting.refunds;
  await notifyAdmin('systemAlerts', {
    title: 'Weekly money summary sent',
    message: `${found.payouts.length ? 'Payments' : 'No payments'} to sellers and ${found.refunds.length ? 'refunds' : 'no refunds'} for ${period} were emailed to you.${waits ? ` ${waits} still ${waits === 1 ? 'waits' : 'wait'} for approval.` : ''}`,
    link: '/admin/audit-log',
  }).catch(() => console.error('The weekly money summary was sent, but its bell note could not be saved'));
  return 1;
}
