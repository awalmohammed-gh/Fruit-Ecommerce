/** Owner-controlled, vendor-scoped staff invitations and grants using existing customer identities. */
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import { vendorData } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { bodyObject, email, id } from '../middleware/validate.js';
import User from '../models/User.js';
import Vendor, { lockApprovedVendor } from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership, { isVendorRole, permissionsByRole, type VendorPermission } from '../models/VendorMembership.js';

function staffGrant(body: Record<string, unknown>) {
  const { role, permissions } = body;
  if (!isVendorRole(role) || role === 'owner') throw new HttpError(400, 'Choose a staff role');
  const allowed: readonly VendorPermission[] = permissionsByRole[role];
  if (permissions === undefined) return { role, permissions: undefined };
  if (!Array.isArray(permissions) || permissions.length > allowed.length ||
    !permissions.every((permission: unknown): permission is VendorPermission =>
      typeof permission === 'string' && allowed.includes(permission as VendorPermission)))
    throw new HttpError(400, 'Permissions must be allowed by the staff role');
  return { role, permissions: [...new Set<VendorPermission>(permissions)] };
}

const expires = 7 * 24 * 60 * 60 * 1000;

/** A role with its permissions as one text, whatever their order, to see whether two grants are the same. */
const grantText = ({ role, permissions }: { role: string; permissions?: readonly string[] | null | undefined }) =>
  JSON.stringify([role, permissions ? [...permissions].sort() : null]);

export const vendorStaff = {
  /**
   * GET /api/vendors/:slug/members (members:invite). The business's team, with each member's name and email so the
   * owner can tell who has access (Phase 9). Only this business's memberships; at most 100. Reads users by the IDs
   * on those memberships only.
   */
  members: async (req: Request, res: Response) => {
    const members = await VendorMembership.find(authorizedVendor(req).data.where({ status: { $ne: 'invited' } }))
      .select('userId role status active permissions').sort({ _id: -1 }).limit(100).lean();
    const people = await User.find({ _id: { $in: members.map(member => member.userId) } }).select('fullName email').lean();
    const byId = new Map(people.map(person => [String(person._id), person]));
    res.json({ members: members.map(member => {
      const person = byId.get(String(member.userId));
      return { ...member, name: person?.fullName ?? '', email: person?.email ?? '' };
    }) });
  },

  /**
   * Invites an existing active account without revealing whether an arbitrary email belongs to GreenFarm. Inviting
   * someone again before they accept replaces the role and permissions, so a mistake can be corrected; the same
   * invitation again changes nothing. A member who already joined is changed in the team list instead.
   */
  invite: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const address = email(req.body);
    const grant = staffGrant(req.body);
    const { id: vendorId, data } = authorizedVendor(req);
    await mongoose.connection.transaction(async session => {
      const user = await User.findOne({ email: address, isActive: true }).select('_id').session(session);
      if (!user) return;
      if (!(await lockApprovedVendor(vendorId, session))) throw new HttpError(404, 'Vendor not found');
      const existing = await VendorMembership.findOne(data.where({ userId: user._id })).select('+invitation').session(session);
      if (existing?.active || existing?.role === 'owner') return;
      const now = new Date();
      const waiting = existing?.status === 'invited' && !!existing.invitation && existing.invitation.expiresAt > now;
      if (waiting && grantText(existing) === grantText(grant)) return;
      const member = existing ?? new VendorMembership(data.insert({ userId: user._id }));
      member.set({
        ...grant, status: 'invited',
        invitation: { invitedBy: req.user._id, invitedAt: now, expiresAt: new Date(now.getTime() + expires) },
      });
      if (existing) member.$where = data.where({});
      await member.save({ session });
      await VendorActivity.create([data.insert({ actor: String(req.user._id), action: 'member-invited', targetUserId: user._id })], { session });
    }).catch((error: { code?: number }) => { if (error.code !== 11000) throw error; });
    res.status(202).json({ message: 'If the account is eligible, the invitation appears in its seller dashboard' });
  },

  /**
   * POST members/invitations/cancel { email }: ends an invitation nobody accepted yet, as if its 7 days were over. The
   * answer is always the same, so it never says whether the email has an account or was invited. Someone who already
   * joined is not touched: they are removed in the team list.
   */
  cancelInvitation: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const address = email(req.body);
    const { data } = authorizedVendor(req);
    await mongoose.connection.transaction(async session => {
      const user = await User.findOne({ email: address }).select('_id').session(session);
      if (!user) return;
      const now = new Date();
      const { modifiedCount } = await VendorMembership.updateOne(
        data.where({ userId: user._id, status: 'invited', 'invitation.expiresAt': { $gt: now } }),
        { $set: { 'invitation.expiresAt': now } }, { session });
      if (modifiedCount) await VendorActivity.create([data.insert({ actor: String(req.user._id), action: 'member-invitation-cancelled', targetUserId: user._id })], { session });
    });
    res.json({ message: 'If an invitation was waiting for this email, it is cancelled' });
  },

  /** The intended signed-in identity sees only its unexpired invitations from approved vendors. */
  invitations: async (req: Request, res: Response) => {
    const invitations = await VendorMembership.find({
      userId: req.user._id, status: 'invited', 'invitation.expiresAt': { $gt: new Date() },
    }).select('vendorId role').lean();
    const vendors = await Vendor.find({ _id: { $in: invitations.map(invitation => invitation.vendorId) }, status: 'approved' })
      .select('name slug').lean();
    const names = new Map(vendors.map(vendor => [String(vendor._id), vendor]));
    res.json({ invitations: invitations.flatMap(invitation => {
      const vendor = names.get(String(invitation.vendorId));
      return vendor ? [{ _id: invitation._id, role: invitation.role, vendor: { name: vendor.name, slug: vendor.slug } }] : [];
    }) });
  },

  /** Acceptance cannot reassign an invitation or revive a revoked or expired grant. */
  accept: async (req: Request, res: Response) => {
    const invitationId = id(req.params.invitationId, 'Invitation ID');
    const vendor = await mongoose.connection.transaction(async session => {
      const now = new Date();
      const member = await VendorMembership.findOne({
        _id: invitationId, userId: req.user._id, status: 'invited', active: false, 'invitation.expiresAt': { $gt: now },
      }).session(session);
      if (!member || member.role === 'owner') throw new HttpError(404, 'Invitation not found');
      const found = await lockApprovedVendor(member.vendorId, session);
      if (!found) throw new HttpError(404, 'Invitation not found');
      const data = vendorData(member.vendorId);
      await VendorMembership.updateOne(data.where({ _id: member._id, userId: req.user._id, status: 'invited' }), {
        $set: { status: 'active', active: true, 'invitation.acceptedAt': now },
      }, { session });
      await VendorActivity.create([data.insert({ actor: String(req.user._id), action: 'member-granted',
        targetUserId: req.user._id })], { session });
      return found;
    });
    res.json({ slug: vendor.slug });
  },

  /** Updates/revokes existing staff. Owners and memberships belonging to other vendors are inaccessible. */
  change: async (req: Request, res: Response) => {
    bodyObject(req.body);
    if (req.body.status !== undefined && req.body.status !== 'revoked')
      throw new HttpError(400, 'This operation can only revoke a membership or change its permissions');
    const { id: vendorId, data } = authorizedVendor(req);
    const memberId = id(req.params.memberId, 'Membership ID');
    const revoke = req.body.status === 'revoked';
    const grant = revoke ? undefined : staffGrant(req.body);
    await mongoose.connection.transaction(async session => {
      if (!(await lockApprovedVendor(vendorId, session))) throw new HttpError(404, 'Vendor not found');
      const existing = await VendorMembership.findOne(data.where({ _id: memberId, role: { $ne: 'owner' } }))
        .session(session).select('+invitation');
      if (!existing) throw new HttpError(404, 'Membership not found');
      if (revoke) existing.status = 'revoked';
      else if (existing.active && grant) existing.set(grant);
      else throw new HttpError(409, 'Only active staff can change roles');
      if (!existing.isModified()) return;
      existing.$where = data.where({});
      await existing.save({ session });
      await VendorActivity.create([data.insert({ actor: String(req.user._id), action: revoke ? 'member-revoked' : 'member-updated',
        targetUserId: existing.userId })], { session });
    });
    res.json({ message: 'Membership updated' });
  },
};
