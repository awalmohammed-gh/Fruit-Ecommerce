/**
 * Seller registry endpoints for the signed-in seller and the platform queue. Module: seller onboarding.
 * - mine (GET /api/vendors/mine): the businesses the user is an active member of, with their permissions.
 * - changes (GET /api/vendors/mine/changes): when the user's memberships or businesses last changed, times only
 *   (services/liveChanges.ts), so an open workspace loads its business again after an approval or a suspension.
 * - updateProfile (PATCH /api/vendors/:slug/profile, settings:write): the public profile, including the logo and the
 *   cover picture an approved seller can add or change later. The approved business name can't be changed here.
 * - queue (GET /api/admin/vendors): the platform list of seller businesses by status, for the Sellers page.
 * Applying to sell moved to the seller onboarding redesign: controllers/sellerApplicationController.ts (applicant)
 * and services/sellerApproval.ts, which creates the vendor and its owner membership when GreenFarm approves. The
 * registration helpers below are still used when a platform operator creates a vendor directly.
 */
import mongoose, { type ClientSession } from 'mongoose';
import type { Request, Response } from 'express';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { authorizedVendor, membershipPermissions } from '../middleware/vendorAuth.js';
import { bodyObject, id, sellerImage, text } from '../middleware/validate.js';
import Vendor, { publicVendorFields, vendorStatuses } from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import { agreementsToAccept } from '../services/vendorAgreements.js';
import { memberChanges } from '../services/liveChanges.js';
import { sameText } from '../config/filledIndex.js';

/** A new claim must also respect pre-existing registry contacts without a claim field. */
export async function ensureVendorEmailAvailable(email: string, session: ClientSession) {
  if (await Vendor.exists({ $or: [{ registrationEmail: sameText(email) }, { 'administration.email': email }] }).session(session))
    throw new HttpError(409, 'This email is already associated with a seller');
}

/** Covers races that are resolved by the unique indexes after input validation. */
export function vendorRegistrationConflict(error: unknown): never {
  const conflict = error as { code?: number; keyPattern?: Record<string, unknown> };
  if (conflict.code === 11000 && conflict.keyPattern?.registrationEmail)
    throw new HttpError(409, 'This email is already associated with a seller');
  if (conflict.code === 11000 && conflict.keyPattern?.slug)
    throw new HttpError(409, 'That shop address is already taken. Choose another.');
  throw error;
}

function imageAddress(body: Record<string, unknown>, key: string) {
  const value = text(body, key, { max: 2048 });
  if (!value) return value;
  let url: URL;
  try { url = new URL(value); } catch { throw new HttpError(400, 'Use HTTPS addresses for seller images'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new HttpError(400, 'Use HTTPS addresses for seller images');
  return value;
}

export const vendorOnboardingController = {
  /** When the signed-in user's own memberships and businesses last changed: one time, no data. */
  changes: async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ changes: await memberChanges(req.user._id) });
  },
  /** Returns only vendors that the signed-in user has an active membership in. */
  mine: async (req: Request, res: Response) => {
    const memberships = await VendorMembership.find({
      userId: req.user._id, active: true, status: { $in: ['active', null] },
    }).select('vendorId role permissions').lean();
    const scopes = new Map(memberships.map(member => [String(member.vendorId), member]));
    const vendors = await Vendor.find({ _id: { $in: memberships.map(member => member.vendorId) } })
      .select(`${publicVendorFields} status operationalStatus selfService profileCompletedAt trustedSeller +reviewReason administration.agreements`).sort({ name: 1, _id: 1 }).lean();
    res.json({ vendors: vendors.map(({ _id, reviewReason, administration, ...vendor }) => {
      const member = scopes.get(String(_id))!;
      // How many agreements the owner still has to accept; nothing else of the private record leaves the server.
      const asked = member.role === 'owner' && !_id.equals(GREENFARM_VENDOR_ID) && ['approved', 'suspended'].includes(vendor.status);
      return { ...vendor, ...(member.role === 'owner' ? { reviewReason } : {}), ...(asked && { agreementsToAccept: agreementsToAccept(administration?.agreements).length }), permissions: membershipPermissions(member) };
    }) });
  },

  /** Saves only public fields and marks the checklist complete after validation. */
  updateProfile: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const vendorId = authorizedVendor(req).id;
    const fields = {
      name: text(req.body, 'businessName', { required: true, max: 120 }),
      description: text(req.body, 'description', { required: true, max: 1000 }),
      location: text(req.body, 'location', { required: true, max: 120 }),
      businessCategory: text(req.body, 'businessCategory', { required: true, max: 80 }),
      logo: imageAddress(req.body, 'logo'),
      coverImage: imageAddress(req.body, 'coverImage'),
    };
    await mongoose.connection.transaction(async session => {
      const vendor = await Vendor.findOne({ _id: vendorId, status: 'approved' }).session(session);
      if (!vendor) throw new HttpError(404, 'Vendor not found');
      if (vendor.name !== fields.name) throw new HttpError(409, 'Contact GreenFarm to change the approved business name');
      // Uploaded through the seller workspace, unless it is the picture already saved (Phase 17, validate.sellerImage).
      sellerImage(fields.logo, 'The logo', [vendor.logo], String(vendorId));
      sellerImage(fields.coverImage, 'The cover image', [vendor.coverImage], String(vendorId));
      Object.assign(vendor, fields);
      vendor.profileCompletedAt ??= new Date();
      if (!vendor.isModified()) return;
      await vendor.save({ session });
      await VendorActivity.create([{ vendorId, actor: String(req.user._id), action: 'profile-updated' }], { session });
    });
    res.json({ message: 'Business profile saved' });
  },

  /** Cursor-based private queue. Application contact is available only in the operator detail view. */
  queue: async (req: Request, res: Response) => {
    const requested = req.query.status ?? 'pending';
    const status = vendorStatuses.find(status => status === requested);
    if (!status && requested !== 'all') throw new HttpError(400, 'Choose an application status');
    const cursor = req.query.before === undefined ? undefined : new mongoose.Types.ObjectId(id(req.query.before, 'Application cursor'));
    const rows = await Vendor.find({
      _id: { $ne: GREENFARM_VENDOR_ID, ...(cursor ? { $lt: cursor } : {}) }, ...(status ? { status } : {}),
    }).select('name slug status operationalStatus location createdAt').sort({ _id: -1 }).limit(26).lean();
    const vendors = rows.slice(0, 25);
    res.json({ vendors, nextCursor: rows.length > 25 ? vendors.at(-1)!._id : null });
  },
};
