/**
 * Which seller agreements a business still has to accept. Module: seller workspace.
 * A business accepts each agreement when it applies (services/sellerApplication.ts). When the wording changes later, its
 * owner accepts the new version in Seller Center. Nothing is blocked meanwhile: the owner sees a notice on every page,
 * and the Super Admin sees who hasn't accepted before choosing the first day of the percentages.
 * Used by controllers/sellerAgreementController.ts, financeController.ts and vendorOnboardingController.ts.
 */
import Vendor from '../models/Vendor.js';
import { SELLER_AGREEMENTS } from '../config/sellerAgreements.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';

type Stored = { key?: string | null; version?: string | null; acceptedAt?: Date | null };

/** The agreements not accepted at their current version. */
export const agreementsToAccept = (stored: Stored[] | null | undefined) =>
  SELLER_AGREEMENTS.filter(({ key, version }) => !stored?.some((entry) => entry.key === key && entry.version === version));

const MOST_NAMES = 50;
/** Businesses on GreenFarm, how many accepted everything, and the names (at most 50) of those that haven't. */
export async function agreementProgress() {
  const selling = { _id: { $ne: GREENFARM_VENDOR_ID }, status: 'approved' as const };
  const missing = { $or: SELLER_AGREEMENTS.map(({ key, version }) => ({ 'administration.agreements': { $not: { $elemMatch: { key, version } } } })) };
  const [sellers, waiting] = await Promise.all([
    Vendor.countDocuments(selling), Vendor.find({ ...selling, ...missing }).select('name').sort({ name: 1 }).lean(),
  ]);
  return { sellers, accepted: sellers - waiting.length, waiting: waiting.slice(0, MOST_NAMES).map(({ _id, name }) => ({ _id, name })), waitingIds: waiting.map(({ _id }) => _id) };
}
