/**
 * Telling sellers about money: GreenFarm's percentage, payments and refunds. Module: finance.
 * Also tellTeamChange: GreenFarm staff changed who works for a business (security audit GF-06).
 * Each business gets a notice in its Seller Center (seen by members who may see earnings; an agreement to accept only by
 * the owner) and its owner an email.
 * Sent in the background after a change is saved, one business after the other, so a mail problem never undoes it.
 */
import type { Types } from 'mongoose';
import type { SellerPayoutDocument } from '../models/SellerPayout.js';
import { maskedNumber } from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import type { VendorRole } from '../models/VendorMembership.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { inBackground } from './background.js';
import { notifyVendor } from './notifications.js';
import { transaction } from './orders.js';
import { sendSellerOwnerEmail } from './sellerEmails.js';

export interface SellerMoneyNotice { title: string; message: string; /** More paragraphs, in the email only. */ more?: string[]; /** The Seller Center page it opens; Earnings when left out. */ page?: 'agreements' }

/** Tells these sellers, or every approved and suspended one when no IDs are given. Returns the task, for tests. */
export function tellSellers(notice: SellerMoneyNotice, vendorIds?: Types.ObjectId[]) {
  return inBackground(`Seller notice (${notice.title})`, async () => {
    const sellers = await Vendor.find({ _id: { $ne: GREENFARM_VENDOR_ID, ...(vendorIds && { $in: vendorIds }) }, status: { $in: ['approved', 'suspended'] } })
      .select('name slug +ownerId +registrationEmail').lean();
    for (const seller of sellers) {
      await transaction((session) => notifyVendor(seller._id, { title: notice.title, message: notice.message, type: 'vendor-money', permission: notice.page ? 'payouts:write' : 'earnings:read', page: notice.page ?? 'earnings' }, session));
      // One address that fails doesn't keep the notice from the sellers after it.
      await sendSellerOwnerEmail(seller, notice).catch(() => console.error('A seller money email could not be sent'));
    }
  });
}

const ROLE_WORDS: Record<VendorRole, string> = { owner: 'owner', manager: 'manager', catalog: 'products', fulfilment: 'orders' };
export type TeamChange = 'member-granted' | 'member-updated' | 'member-revoked';

/**
 * Tells a business that GreenFarm staff changed its team (security audit GF-06): a notice in Seller Center for members
 * who manage the team, and an email to the owner, so nobody is added without the business knowing. Returns the task.
 */
export function tellTeamChange(vendorId: Types.ObjectId, member: { fullName?: string | null; email: string }, change: TeamChange, role: VendorRole) {
  return inBackground('Seller team notice', async () => {
    const seller = await Vendor.findOne({ _id: vendorId, status: { $in: ['approved', 'suspended', 'pending'] } }).select('name slug +ownerId +registrationEmail').lean();
    if (!seller) return;
    const who = `${member.fullName?.trim() || 'An account'} (${member.email})`;
    const title = 'GreenFarm changed your team';
    const message = change === 'member-revoked' ? `GreenFarm removed ${who} from your team.`
      : change === 'member-granted' ? `GreenFarm gave ${who} ${ROLE_WORDS[role]} access to your business.`
        : `GreenFarm changed the access of ${who}. Their role is now ${ROLE_WORDS[role]}.`;
    await transaction((session) => notifyVendor(seller._id, { title, message, type: 'vendor-team', permission: 'members:invite', page: 'settings' }, session));
    await sendSellerOwnerEmail(seller, { title, message, more: ["You can see everyone with access under Settings in Seller Center. If you didn't ask for this, contact GreenFarm."], page: 'settings' });
  });
}

/** Tells a seller their money was sent, by staff or by Paystack. */
export function tellPaid({ vendorId, amount, to, orders, reference }: SellerPayoutDocument) {
  void tellSellers({ title: 'GreenFarm paid you', message: `We sent GH₵${amount.toFixed(2)} to your ${to.provider} account ${maskedNumber(to.number)} for ${orders.length} ${orders.length === 1 ? 'order' : 'orders'}. Reference: ${reference}.`,
    more: ['If it has not arrived, contact GreenFarm with this reference.'] }, [vendorId]);
}
