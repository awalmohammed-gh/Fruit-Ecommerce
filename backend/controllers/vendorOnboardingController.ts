/**
 * Seller applications and onboarding. The authenticated customer is the owner, and the
 * registry, grant, audit event and private administrator notice commit together.
 *
 * Seller Center Phase B: POST /api/vendors/apply takes the guided application (services/sellerApplication.ts
 * applicationFields "submit"): business details, the Ghana location, an optional logo and registration number, and
 * acceptTerms: true for the current seller terms (config/sellerTerms.ts). The public profile (description, logo,
 * "City, Region") is filled in from it and marked complete, so an approved seller can list products straight away.
 * The private location, WhatsApp number, terms acceptance and any verification documents (taken from the
 * applicant's own saved draft, never from the request) go in the excluded administration subdocument, and the draft
 * is deleted in the same transaction. Selling rights still come only from the owner membership created here and
 * the admin's approval; the user's account role is not changed.
 *
 * Seller Center Phase C: the owner of a rejected self-service application resubmits through the same endpoint. The
 * existing business is updated in place (same record, owner membership and registration email), returns to pending
 * with GreenFarm's earlier note cleared, records a "resubmitted" activity event and tells the platform admins. Its
 * documents become the draft's; files no longer listed anywhere are deleted from storage after the commit.
 */
import mongoose, { type ClientSession } from 'mongoose';
import type { Request, Response } from 'express';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { authorizedVendor, membershipPermissions } from '../middleware/vendorAuth.js';
import { bodyObject, id, text } from '../middleware/validate.js';
import { SELLER_TERMS_VERSION } from '../config/sellerTerms.js';
import SellerApplicationDraft from '../models/SellerApplicationDraft.js';
import Vendor, { publicVendorFields, vendorStatuses } from '../models/Vendor.js';
import { applicationFields } from '../services/sellerApplication.js';
import { inBackground } from '../services/background.js';
import { deleteUnreferenced } from './sellerApplicationController.js';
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
  /**
   * Submits the guided application. The account email is bound to the signed-in identity; the owner, status and
   * documents never come from the request.
   * @returns 201 { vendor: { slug, name, status } } for a new application, 200 for a resubmitted one. Errors: 400 a
   *   field needs attention or the terms weren't accepted, 409 already applied or the shop address is taken.
   */
  apply: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const fields = applicationFields(req.body, 'submit');
    if (req.body.acceptTerms !== true) throw new HttpError(400, 'Read and accept the GreenFarm seller terms to apply');
    const { businessName: name, slug, businessCategory, description, logo } = fields;
    const registrationEmail = req.user.email;
    let replacedDocuments: string[] = [];
    let resubmitted = false;
    const vendor = await mongoose.connection.transaction(async session => {
      replacedDocuments = [];
      resubmitted = false;
      const draft = await SellerApplicationDraft.findOne({ userId: req.user._id }).session(session).lean();
      const now = new Date();
      const rejected = await Vendor.findOne({ ownerId: req.user._id, status: 'rejected', selfService: true })
        .select('+administration +reviewReason').session(session);
      if (rejected) {
        resubmitted = true;
        const kept = new Set((draft?.documents ?? []).map((item) => item.publicId));
        replacedDocuments = (rejected.administration?.documents ?? []).map((item) => item.publicId).filter((publicId) => !kept.has(publicId));
        rejected.set({
          name, slug, description, logo, location: `${fields.city}, ${fields.region}`, businessCategory,
          status: 'pending', reviewReason: undefined, profileCompletedAt: now,
        });
        // Path by path, so the registry contact, verification status and review history stay as they are.
        const privateFields = {
          phone: fields.businessPhone, whatsapp: fields.whatsapp || undefined,
          registrationNumber: fields.registrationNumber || undefined, registrationCountry: fields.registrationNumber ? 'GH' : undefined,
          region: fields.region, city: fields.city, address: fields.address,
          digitalAddress: fields.digitalAddress || undefined, pickupNotes: fields.pickupNotes || undefined,
          termsAcceptedAt: now, termsVersion: SELLER_TERMS_VERSION,
          documents: draft?.documents?.length ? draft.documents : undefined,
        };
        for (const [key, value] of Object.entries(privateFields)) rejected.set(`administration.${key}`, value);
        await rejected.save({ session });
        await SellerApplicationDraft.deleteOne({ userId: req.user._id }).session(session);
        await VendorActivity.create([{ vendorId: rejected._id, actor: String(req.user._id), action: 'resubmitted', status: 'pending' }], { session });
        await createNotification({
          audience: 'individual', recipientAccount: 'admin', recipient: 'admin', type: 'vendor-application',
          title: 'Seller application resubmitted', message: `${name} updated its application and sent it back for review.`,
          link: `/admin/vendors?review=${rejected._id}`,
        }, session);
        return rejected;
      }
      await ensureVendorEmailAvailable(registrationEmail, session);
      const created = await new Vendor({
        slug, name, description, logo, location: `${fields.city}, ${fields.region}`, businessCategory,
        ownerId: req.user._id, registrationEmail, selfService: true, profileCompletedAt: now, status: 'pending',
        administration: {
          email: registrationEmail, phone: fields.businessPhone, whatsapp: fields.whatsapp || undefined,
          registrationNumber: fields.registrationNumber || undefined, registrationCountry: fields.registrationNumber ? 'GH' : undefined,
          region: fields.region, city: fields.city, address: fields.address,
          digitalAddress: fields.digitalAddress || undefined, pickupNotes: fields.pickupNotes || undefined,
          termsAcceptedAt: now, termsVersion: SELLER_TERMS_VERSION,
          documents: draft?.documents?.length ? draft.documents : undefined,
        },
      }).save({ session });
      await SellerApplicationDraft.deleteOne({ userId: req.user._id }).session(session);
      await VendorMembership.create([{ vendorId: created._id, userId: req.user._id, role: 'owner', status: 'active' }], { session });
      await VendorActivity.create([{ vendorId: created._id, actor: String(req.user._id), action: 'created', status: 'pending' }], { session });
      await createNotification({
        audience: 'individual', recipientAccount: 'admin', recipient: 'admin', type: 'vendor-application',
        title: 'New seller application', message: `${name} applied to sell on GreenFarm.`,
        link: `/admin/vendors?review=${created._id}`,
      }, session);
      return created;
    }).catch(vendorRegistrationConflict);
    if (replacedDocuments.length) inBackground('Replaced seller documents', () => deleteUnreferenced(replacedDocuments));
    res.status(resubmitted ? 200 : 201).json({ vendor: { slug: vendor.slug, name: vendor.name, status: vendor.status } });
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
