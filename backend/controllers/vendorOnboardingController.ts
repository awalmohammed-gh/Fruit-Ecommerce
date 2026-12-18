/**
 * Seller applications and onboarding. The authenticated customer is the owner, and the
 * registry, grant, audit event and private administrator notice commit together.
 */
import mongoose, { type ClientSession } from 'mongoose';
import type { Request, Response } from 'express';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { authorizedVendor, membershipPermissions } from '../middleware/vendorAuth.js';
import { bodyObject, id, phone, text } from '../middleware/validate.js';
import Vendor, { publicVendorFields, vendorSlug, vendorStatuses } from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import { createNotification } from '../services/notifications.js';

/** A new claim must also respect pre-existing registry contacts without a claim field. */
export async function ensureVendorEmailAvailable(email: string, session: ClientSession) {
  if (await Vendor.exists({ $or: [{ registrationEmail: email }, { 'administration.email': email }] }).session(session))
    throw new HttpError(409, 'This email is already associated with a seller');
}

/** Covers races that are resolved by the unique indexes after input validation. */
export function vendorRegistrationConflict(error: unknown): never {
  const conflict = error as { code?: number; keyPattern?: Record<string, unknown> };
  if (conflict.code === 11000 && conflict.keyPattern?.registrationEmail)
    throw new HttpError(409, 'This email is already associated with a seller');
  if (conflict.code === 11000 && conflict.keyPattern?.slug)
    throw new HttpError(409, 'That business slug is already taken');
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
  /** The account email is bound to the signed-in identity, including existing account verification policy. */
  apply: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const slug = text(req.body, 'slug', { required: true, max: 60 }).toLowerCase();
    if (slug === 'greenfarm' || !vendorSlug.test(slug)) throw new HttpError(400, 'Choose an available business slug using letters, numbers and hyphens');
    const name = text(req.body, 'businessName', { required: true, max: 120 });
    const location = text(req.body, 'location', { required: true, max: 120 });
    const businessCategory = text(req.body, 'businessCategory', { required: true, max: 80 });
    const businessPhone = phone(req.body, true, 'businessPhone');
    const registrationEmail = req.user.email;
    const vendor = await mongoose.connection.transaction(async session => {
      await ensureVendorEmailAvailable(registrationEmail, session);
      const created = await new Vendor({
        slug, name, location, businessCategory, ownerId: req.user._id, registrationEmail, selfService: true,
        administration: { email: registrationEmail, phone: businessPhone }, status: 'pending',
      }).save({ session });
      await VendorMembership.create([{ vendorId: created._id, userId: req.user._id, role: 'owner', status: 'active' }], { session });
      await VendorActivity.create([{ vendorId: created._id, actor: String(req.user._id), action: 'created', status: 'pending' }], { session });
      await createNotification({
        audience: 'individual', recipientAccount: 'admin', recipient: 'admin', type: 'vendor-application',
        title: 'New seller application', message: `${name} applied to sell on GreenFarm.`,
        link: `/admin/vendors?review=${created._id}`,
      }, session);
      return created;
    }).catch(vendorRegistrationConflict);
    res.status(201).json({ vendor: { slug: vendor.slug, name: vendor.name, status: vendor.status } });
  },

  /** Returns only vendors that the signed-in user has an active membership in. */
  mine: async (req: Request, res: Response) => {
    const memberships = await VendorMembership.find({
      userId: req.user._id, active: true, status: { $in: ['active', null] },
    }).select('vendorId role permissions').lean();
    const scopes = new Map(memberships.map(member => [String(member.vendorId), member]));
    const vendors = await Vendor.find({ _id: { $in: memberships.map(member => member.vendorId) } })
      .select(`${publicVendorFields} status operationalStatus selfService profileCompletedAt trustedSeller +reviewReason`).sort({ name: 1, _id: 1 }).lean();
    res.json({ vendors: vendors.map(({ _id, reviewReason, ...vendor }) => {
      const member = scopes.get(String(_id))!;
      return { ...vendor, ...(member.role === 'owner' ? { reviewReason } : {}), permissions: membershipPermissions(member) };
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
