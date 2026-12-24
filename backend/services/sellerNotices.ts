/**
 * Telling sellers about money: GreenFarm's percentage, payments and refunds. Module: finance.
 * Each business gets a notice in its Seller Center (seen by members who may see earnings; an agreement to accept only by
 * the owner) and its owner an email.
 * Sent in the background after a change is saved, one business after the other, so a mail problem never undoes it.
 */
import type { Types } from 'mongoose';
import type { SellerPayoutDocument } from '../models/SellerPayout.js';
import { maskedNumber } from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { inBackground } from './background.js';
import { notifyVendor } from './notifications.js';
import { transaction } from './orders.js';
import { sendSellerMoneyEmail } from './sellerEmails.js';

export interface SellerMoneyNotice { title: string; message: string; /** More paragraphs, in the email only. */ more?: string[]; /** The Seller Center page it opens; Earnings when left out. */ page?: 'agreements' }

/** Tells these sellers, or every approved and suspended one when no IDs are given. Returns the task, for tests. */
export function tellSellers(notice: SellerMoneyNotice, vendorIds?: Types.ObjectId[]) {
  return inBackground(`Seller notice (${notice.title})`, async () => {
    const sellers = await Vendor.find({ _id: { $ne: GREENFARM_VENDOR_ID, ...(vendorIds && { $in: vendorIds }) }, status: { $in: ['approved', 'suspended'] } })
      .select('name slug +ownerId +registrationEmail').lean();
    for (const seller of sellers) {
      await transaction((session) => notifyVendor(seller._id, { title: notice.title, message: notice.message, type: 'vendor-money', permission: notice.page ? 'payouts:write' : 'earnings:read', page: notice.page ?? 'earnings' }, session));
      // One address that fails doesn't keep the notice from the sellers after it.
      await sendSellerMoneyEmail(seller, notice).catch(() => console.error('A seller money email could not be sent'));
    }
  });
}

/** Tells a seller their money was sent, by staff or by Paystack. */
export function tellPaid({ vendorId, amount, to, orders, reference }: SellerPayoutDocument) {
  void tellSellers({ title: 'GreenFarm paid you', message: `We sent GH₵${amount.toFixed(2)} to your ${to.provider} account ${maskedNumber(to.number)} for ${orders.length} ${orders.length === 1 ? 'order' : 'orders'}. Reference: ${reference}.`,
    more: ['If it has not arrived, contact GreenFarm with this reference.'] }, [vendorId]);
}
