/**
 * Telling sellers about money: GreenFarm's percentage, payments and refunds. Module: finance.
 * Each business gets a notice in its Seller Center (seen by members who may see earnings; an agreement to accept only by
 * the owner) and its owner an email.
 * Sent in the background after a change is saved, one business after the other, so a mail problem never undoes it.
 */
import type { Types } from 'mongoose';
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
