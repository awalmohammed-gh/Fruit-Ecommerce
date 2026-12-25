/**
 * Sending a seller's money through Paystack. Module: finance.
 * Used by controllers/financeController.ts (staff send, check, and type Paystack's code) and momoController.ts
 * (Paystack's notices). The rules of a payment itself stay in services/sellerEarnings.ts.
 *
 * How it goes:
 *   1. startPayout locks the orders and saves the payment as "sending". Only after that is saved is Paystack called. A
 *      payment a staff member started first waits for a second person's approval (approvePayout); until then it is
 *      never sent, and checking it changes nothing.
 *   2. sendTransfer gives Paystack the account, then asks it to send the money.
 *   3. checkTransfer asks Paystack what happened, and only its answer finishes the payment: sent means paid; failed or
 *      returned means the orders are ready to be paid again. Anything else means wait.
 *
 * Why it can't pay twice: a payment has one reference, made from its own ID, and is sent once. No answer from Paystack is
 * never read as "not sent": the orders stay locked until Paystack itself says so.
 *
 * Mobile money only. Sellers type their bank's name themselves, so a bank account is still paid by hand.
 */
import type { ClientSession, Types } from 'mongoose';
import { MOMO_NETWORKS } from '../models/RiderPaymentSettings.js';
import { recordOperation, type OperationAction } from '../models/PlatformOperation.js';
import SellerPayout, { type SellerPayoutDocument } from '../models/SellerPayout.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import { HttpError } from '../middleware/errors.js';
import { financeSettings } from './finance.js';
import { notifyAdmin } from './notifications.js';
import { transaction } from './orders.js';
import { paystackCall, paystackOn, PaystackUnavailable } from './paystack.js';
import { cancelPayout, markPaid } from './sellerEarnings.js';
import { tellPaid, tellSellers } from './sellerNotices.js';
import { ACCOUNT_WAIT_HOURS } from './withdrawals.js';

/** Paystack's code for each network a seller can choose. */
const NETWORK_CODES: Record<string, string> = { [MOMO_NETWORKS.mtn]: 'MTN', [MOMO_NETWORKS.telecel]: 'VOD', [MOMO_NETWORKS.at]: 'ATL' };
/** Paystack's answers that mean the seller doesn't have the money, in plain words. Every other answer except "success" means wait. */
const NOT_SENT: Record<string, string> = { failed: 'the payment failed', reversed: 'the money came back', rejected: 'the payment was rejected', abandoned: "its code wasn't typed in time" };
/** A payment Paystack still doesn't know after this long never reached it: our own call ends after 15 seconds. */
const UNKNOWN_AFTER_MS = 10 * 60_000;

export const TRANSFER_REFERENCE = /^gf-pay-([a-f0-9]{24})$/;
const referenceOf = (payout: SellerPayoutDocument) => `gf-pay-${payout._id}`;
const cedis = (amount: number) => `GH₵${amount.toFixed(2)}`;
/** Who the records name when Paystack's answer finished a payment. */
const PAYSTACK = { _id: 'paystack', email: 'Paystack' };

/** Why this seller can't be paid through Paystack now (null: they can). The page and the payment use the same answer. */
export async function whyNotPaystack(vendorId: Types.ObjectId, session: ClientSession | null = null) {
  if (!paystackOn()) return "Paystack isn't set up";
  if (!(await financeSettings(session)).paystackPayouts) return 'Sending through Paystack is off. The Super Admin turns it on in Tax & money settings.';
  const account = await SellerPayoutDetails.findById(vendorId).session(session).lean();
  if (!account) return "This seller hasn't said where to send their money yet";
  if (account.method !== 'mobile-money' || !NETWORK_CODES[account.provider]) return 'Paystack sends to mobile money only. Pay this account by hand.';
  if (account.changedAt.getTime() > Date.now() - ACCOUNT_WAIT_HOURS * 3_600_000) return `This account was changed in the last ${ACCOUNT_WAIT_HOURS} hours, so Paystack can't be used yet. Phone the seller first.`;
  return null;
}

/** Finishes a payment with Paystack's answer, once however many times it arrives, and writes it in the log. */
const finish = (action: OperationAction, payout: SellerPayoutDocument, reason: string | undefined, work: (session: ClientSession) => ReturnType<typeof cancelPayout>) =>
  transaction(async (session) => {
    const result = await work(session);
    if (result.changed) await recordOperation(PAYSTACK, action, { kind: 'seller', id: String(payout.vendorId), label: `${cedis(payout.amount)}, ${referenceOf(payout)}` }, undefined, session, reason);
    return result;
  });

const warnStaff = (payout: SellerPayoutDocument, title: string, message: string) =>
  notifyAdmin('systemAlerts', { title, message, link: `/admin/finance/sellers/${payout.vendorId}` });

async function paid(payout: SellerPayoutDocument) {
  const result = await finish('seller-payout-paid', payout, undefined, (session) => markPaid(String(payout._id), referenceOf(payout), PAYSTACK.email, session, 'paystack'));
  if (result.changed) tellPaid(result.payout);
  return result.payout;
}

/** The seller doesn't have the money: its orders are ready to be paid again. */
async function notSent(payout: SellerPayoutDocument, reason: string) {
  const why = `Paystack: ${reason}`.slice(0, 300);
  const { payout: ended, changed, wasPaid } = await finish('seller-payout-cancelled', payout, why, (session) => cancelPayout(String(payout._id), why, PAYSTACK.email, session, 'paystack'));
  if (!changed) return ended;
  await warnStaff(payout, 'A payment to a seller did not go through', `${cedis(payout.amount)} was not received. ${why}. It can be paid again.`);
  // They were told it was paid, so they must hear that it came back.
  if (wasPaid) void tellSellers({ title: 'Your payment came back', message: `${cedis(payout.amount)} could not be delivered to your ${payout.to.provider} account, so it came back to GreenFarm. Check your payment account. We will send it again.` }, [payout.vendorId]);
  return ended;
}

interface Transfer { status: string; amount: number; currency: string; transfer_code?: string; gateway_response?: string | null }

/**
 * Asks Paystack what happened to a payment and records it. Safe to call at any time and more than once.
 * @param refusal what Paystack said when it refused to send, if it did.
 */
export async function checkTransfer(payout: SellerPayoutDocument, refusal?: string): Promise<SellerPayoutDocument> {
  // Not approved yet, so never sent: Paystack can't know it, and that must not cancel it.
  if (payout.waitsForApproval) return payout;
  const found = await paystackCall<Transfer>(`/transfer/verify/${referenceOf(payout)}`);
  if (!found) {
    // Once Paystack gave it a code it has the payment, whatever it answers now.
    if (payout.status !== 'sending' || payout.transferCode) return payout;
    if (refusal) return notSent(payout, refusal);
    // Sent once approved, so a payment that waited for approval counts from then.
    const started = (payout.approvedAt ?? (payout as unknown as { createdAt: Date }).createdAt).getTime();
    return started < Date.now() - UNKNOWN_AFTER_MS ? notSent(payout, 'it never received this payment') : payout;
  }
  if (found.currency !== 'GHS' || found.amount !== Math.round(payout.amount * 100)) {
    await warnStaff(payout, 'A payment to a seller needs checking', `Paystack shows a different amount for ${referenceOf(payout)}. Look at it in the Paystack dashboard before paying this seller again.`);
    return payout;
  }
  const why = NOT_SENT[found.status];
  if (why) return notSent(payout, found.gateway_response || why);
  if (found.status === 'success') {
    if (payout.status !== 'cancelled') return paid(payout);
    await warnStaff(payout, 'A cancelled payment was sent after all', `Paystack sent ${cedis(payout.amount)} (${referenceOf(payout)}) after it was cancelled here. Correct this seller's money before paying them again.`);
    return payout;
  }
  if (payout.status !== 'sending') return payout;
  // Still on its way, or waiting for the code Paystack sent to the business's phone.
  const waiting = { needsCode: found.status === 'otp', ...(found.transfer_code && { transferCode: found.transfer_code }) };
  return await SellerPayout.findOneAndUpdate({ _id: payout._id, status: 'sending' }, { $set: waiting }, { returnDocument: 'after' }) ?? payout;
}

/** Checks a payment, or leaves it as it is when Paystack can't be reached: a notice or "Check" settles it later. */
const checkIfPossible = (payout: SellerPayoutDocument, refusal?: string) =>
  checkTransfer(payout, refusal).catch((error: unknown) => { if (error instanceof PaystackUnavailable) return payout; throw error; });

/** Sends a payment that startPayout has just saved. Called once for each payment, never again. */
export async function sendTransfer(payout: SellerPayoutDocument) {
  if (payout.waitsForApproval) throw new HttpError(409, 'This payment waits for approval before Paystack can send it');
  const { provider, number, name } = payout.to;
  let recipient: string | undefined;
  try {
    const saved = await paystackCall<{ recipient_code?: string }>('/transferrecipient', { method: 'POST',
      body: { type: 'mobile_money', name, account_number: number.replace(/\s/g, ''), bank_code: NETWORK_CODES[provider], currency: 'GHS' } });
    recipient = saved?.recipient_code;
  } catch (error) {
    if (!(error instanceof PaystackUnavailable)) throw error;
    // Nothing was asked to be sent yet, so whatever went wrong, no money moved.
    return notSent(payout, error.refusal ?? "it couldn't be reached");
  }
  if (!recipient) return notSent(payout, "it doesn't accept this account");

  let refusal: string | undefined;
  try {
    const sent = await paystackCall<Transfer>('/transfer', { method: 'POST',
      body: { source: 'balance', amount: Math.round(payout.amount * 100), currency: 'GHS', recipient, reference: referenceOf(payout), reason: 'GreenFarm payment for your sales' } });
    if (!sent) refusal = "it doesn't accept this account";
  } catch (error) {
    if (!(error instanceof PaystackUnavailable)) throw error;
    refusal = error.refusal;
  }
  return checkIfPossible(payout, refusal);
}

/** Gives Paystack the code it sent to the business's phone. A wrong code leaves the payment waiting for the right one. */
export async function confirmTransfer(payout: SellerPayoutDocument, code: string) {
  if (payout.status !== 'sending' || !payout.needsCode || !payout.transferCode) throw new HttpError(409, "Paystack isn't waiting for a code. Reload the page.");
  try {
    await paystackCall('/transfer/finalize_transfer', { method: 'POST', body: { transfer_code: payout.transferCode, otp: code } });
  } catch (error) {
    if (!(error instanceof PaystackUnavailable)) throw error;
    if (error.refusal) throw new HttpError(400, `Paystack didn't accept this code: ${error.refusal}`);
  }
  return checkIfPossible(payout);
}

/** Paystack's notice about a transfer. The notice itself is never believed: Paystack is asked. */
export async function settleTransfer(reference: string) {
  const id = TRANSFER_REFERENCE.exec(reference)?.[1];
  const payout = id && await SellerPayout.findOne({ _id: id, via: 'paystack' });
  if (payout) await checkTransfer(payout);
}
