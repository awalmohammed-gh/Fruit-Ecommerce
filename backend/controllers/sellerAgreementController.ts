/**
 * The seller agreements of a business that already sells (/api/vendors/:slug/agreements). Module: seller workspace.
 * GET: every member may read them. POST: only the owner accepts, because it binds the business.
 * Security: the business comes from vendorAuth, never from the request. What is accepted is checked against the wording
 * in force, so a page opened before a change can't accept words its owner never saw. Earlier acceptances are kept.
 */
import type { Request, Response } from 'express';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { SELLER_AGREEMENTS } from '../config/sellerAgreements.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { transaction } from '../services/orders.js';
import { agreementsToAccept } from '../services/vendorAgreements.js';

export const sellerAgreements = {
  /** GET: { agreements: [{ key, title, version, summary, points, acceptedAt | null }], canAccept }. */
  list: async (req: Request, res: Response) => {
    const { id, permissions } = authorizedVendor(req);
    const vendor = await Vendor.findById(id).select('administration.agreements').lean();
    const stored = vendor?.administration?.agreements ?? [];
    res.json({
      agreements: id.equals(GREENFARM_VENDOR_ID) ? [] : SELLER_AGREEMENTS.map((agreement) => ({
        ...agreement, acceptedAt: stored.find((entry) => entry.key === agreement.key && entry.version === agreement.version)?.acceptedAt ?? null,
      })),
      canAccept: permissions.includes('payouts:write'),
    });
  },

  /** POST { accepted: [{ key, version }] }: every agreement still to accept, at the version that was on screen. */
  accept: async (req: Request, res: Response) => {
    const { id, data } = authorizedVendor(req);
    if (id.equals(GREENFARM_VENDOR_ID)) throw new HttpError(409, "GreenFarm's own store has no seller agreement");
    validate.bodyObject(req.body);
    const { accepted } = req.body;
    if (!Array.isArray(accepted) || accepted.length > SELLER_AGREEMENTS.length) throw new HttpError(400, 'Read and accept every agreement');
    const ticked = new Set(accepted.map((entry: unknown) => {
      validate.bodyObject(entry);
      return `${String(entry.key)} ${String(entry.version)}`;
    }));
    // Read and written in one transaction: a second tap finds nothing left to accept.
    await transaction(async (session) => {
      const vendor = await Vendor.findById(id).select('administration.agreements').session(session).lean();
      const open = agreementsToAccept(vendor?.administration?.agreements);
      if (!open.length) return;
      if ([...ticked].some((entry) => !SELLER_AGREEMENTS.some(({ key, version }) => entry === `${key} ${version}`)))
        throw new HttpError(409, 'An agreement changed while you were reading. Reload the page and read it again.');
      if (open.some(({ key, version }) => !ticked.has(`${key} ${version}`))) throw new HttpError(400, 'Read and accept every agreement');
      const acceptedAt = new Date(), by = String(req.user._id);
      const terms = open.find(({ key }) => key === 'seller-terms');
      await Vendor.updateOne({ _id: id }, {
        $push: { 'administration.agreements': { $each: open.map(({ key, version }) => ({ key, version, acceptedAt, acceptedBy: by })) } },
        ...(terms && { $set: { 'administration.termsAcceptedAt': acceptedAt, 'administration.termsVersion': terms.version } }),
      }, { session, runValidators: true });
      await VendorActivity.create([data.insert({ actor: by, action: 'agreements-accepted' })], { session });
    });
    res.json({ message: 'Thank you. Your acceptance is saved.' });
  },
};
