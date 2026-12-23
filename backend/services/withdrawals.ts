/**
 * "Request withdrawal": a seller asks for the money that is ready. Module: finance.
 * Used by controllers/sellerEarningsController.ts (the owner asks, or stops asking), financeController.ts (staff say no)
 * and services/sellerEarnings.ts (paying ends the request).
 *
 * A request moves no money and sets no order aside. It only tells GreenFarm's finance staff that the seller wants to be
 * paid now; they pay with the same "Pay" steps as always, which work the amount out again. So a request can never pay
 * an order twice, and a wrong one can always be refused.
 *
 * The request is kept on the seller's payment account (models/SellerPayoutDetails.ts), one per seller, so there can
 * only be one at a time, and changing the account ends it. What the seller sees:
 *   Requested -> Being sent (staff started a payment) -> Paid; or Refused, with the reason.
 *
 * Every rule is in `whyNot`, which both the page and the request itself use, so they can never disagree.
 */
import type { ClientSession, Types } from 'mongoose';
import SellerPayout from '../models/SellerPayout.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import { HttpError } from '../middleware/errors.js';
import { financeSettings } from './finance.js';
import { nextPayout } from './sellerEarnings.js';

/** The smallest amount a seller can ask for, in cedis. Less than this is still paid on the promised day. */
export const MIN_WITHDRAWAL = 50;
/** After the payment account is added or changed, nobody can ask for money for this long: time for the owner to notice. */
export const ACCOUNT_WAIT_HOURS = 48;

const moment = (date: Date) => date.toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

/** A seller's withdrawal now: what they would get, their request, the last refusal, and why they can't ask (null: they can). */
export async function withdrawalOf(vendorId: Types.ObjectId, session: ClientSession | null = null) {
  // One after the other: a transaction can't run several reads at once.
  const { payoutsOpen } = await financeSettings(session);
  const account = await SellerPayoutDetails.findById(vendorId).session(session).lean();
  const sending = !!await SellerPayout.exists({ vendorId, open: true }).session(session);
  const { amount } = await nextPayout(vendorId, session);
  const request = account?.request ?? null;

  function whyNot() {
    if (!payoutsOpen) return "GreenFarm doesn't pay sellers through this page yet";
    if (!account) return 'First add where GreenFarm should send your money';
    if (sending) return 'Your money is already being sent';
    if (request) return 'You already asked for your money. GreenFarm is looking at it.';
    const from = new Date(account.changedAt.getTime() + ACCOUNT_WAIT_HOURS * 3_600_000);
    if (from > new Date()) return `Where your money goes was changed. To keep your money safe, you can withdraw from ${moment(from)}.`;
    if (amount < MIN_WITHDRAWAL) return `You can withdraw when at least GH₵${MIN_WITHDRAWAL} is ready`;
    return null;
  }
  return { amount, minimum: MIN_WITHDRAWAL, sending, request: request && { amount: request.amount, at: request.at }, refused: account?.refused ?? null, whyNot: whyNot(), account };
}

/**
 * The owner asks for everything that is ready, in the caller's transaction. `expected` is the amount they saw; the
 * amount itself always comes from the orders, never from the browser. Refused with a 409 when a rule says no.
 */
export async function requestWithdrawal(vendorId: Types.ObjectId, expected: number, by: Types.ObjectId, session: ClientSession) {
  const { amount, whyNot, account } = await withdrawalOf(vendorId, session);
  if (whyNot || !account) throw new HttpError(409, whyNot ?? 'First add where GreenFarm should send your money');
  if (amount !== expected) throw new HttpError(409, 'The amount changed while you were looking. Reload the page and check it.');
  // Only if nobody asked, and nobody changed the account, since the checks above.
  const { modifiedCount } = await SellerPayoutDetails.updateOne({ _id: vendorId, changedAt: account.changedAt, request: null },
    { $set: { request: { amount, at: new Date(), by } }, $unset: { refused: 1 } }, { session });
  if (!modifiedCount) throw new HttpError(409, 'Something changed just now. Reload the page and try again.');
  return { amount, to: account };
}

/** Ends a request nobody has started paying: the seller changed their mind, or staff refuse it with a reason. */
export async function endRequest(vendorId: Types.ObjectId, session: ClientSession, refusal?: string) {
  if (await SellerPayout.exists({ vendorId, open: true }).session(session)) throw new HttpError(409, 'This money is already being sent');
  const request = (await SellerPayoutDetails.findById(vendorId).select('request').session(session).lean())?.request;
  if (!request) throw new HttpError(409, 'There is no withdrawal request any more. Reload the page.');
  await SellerPayoutDetails.updateOne({ _id: vendorId },
    { $unset: { request: 1 }, ...(refusal && { $set: { refused: { amount: request.amount, reason: refusal, at: new Date() } } }) }, { session });
  return request;
}
