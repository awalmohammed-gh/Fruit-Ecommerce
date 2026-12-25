/**
 * Vendor-owned audit events for registry, membership, listing and settings changes. Only controlled
 * application paths write these records. Event details carry identifiers and status, without credentials.
 * Seller Center Phase C: "resubmitted" (the owner sent a rejected application back for review) and
 * "platform-document-viewed" (a platform operator opened one of the application's private verification documents;
 * documentKind says which, never where it is stored).
 * Phase 10 step 5: "promotion-included" (a GreenFarm campaign holds the listing; reason names the campaign and its
 * dates) and "promotion-removed" (an admin's edit took the listing out of the campaign). Prices never change.
 * Phase 10 step 6: "status-changed" also keeps the operator's account ID and the stated reason, and an index on
 * action and time serves the platform moderation log (services/moderationLog.ts).
 * Phase 14: "platform-vendor-orders-viewed" (an operator opened the seller's orders in the admin) and
 * "platform-vendor-performance-viewed" (an operator opened the seller's performance figures). Both appear in the
 * platform audit log (services/auditLog.ts).
 * Pre-orders: "preorder-arrival" and "preorder-date-changed" (the seller's team; reason says what), and
 * "payout-details-changed": the owner changed where their money is sent (never the number). "withdrawal-requested" and
 * "withdrawal-stopped": the owner asked GreenFarm for the money that is ready, or took that back. "platform-order-refunded":
 * GreenFarm gave a customer money back. "agreements-accepted": the owner accepted new wording of the seller agreements.
 * "platform-order-created": GreenFarm placed an order for a customer who phoned.
 * "preorders-suspended" and "preorders-allowed" (a platform operator, with the reason).
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { GREENFARM_VENDOR_ID, vendorData } from '../config/vendorOwnership.js';
import { recordOperation, type OperationAction } from './PlatformOperation.js';

const platformOrderActions = [
  'platform-order-inspected', 'platform-order-status', 'platform-order-rider-notice', 'platform-order-handover',
  'platform-delivery-assigned', 'platform-delivery-inspected', 'platform-delivery-completed',
  'platform-order-refunded', 'platform-order-created',
] as const;

const schema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  actor: { type: String, required: true },
  // A managed operator's account ID stays stable across email changes.
  platformActorId: { type: String, maxlength: 40 },
  action: {
    type: String, required: true,
    enum: ['created', 'status-changed', 'profile-updated', 'member-invited', 'member-invitation-cancelled', 'member-granted', 'member-revoked', 'member-updated',
      'product-created', 'product-updated', 'product-archived', 'product-moderated', 'settings-updated', 'order-updated',
      'platform-vendor-inspected', 'platform-vendor-orders-viewed', 'platform-vendor-performance-viewed', 'trust-changed', 'resubmitted', 'platform-document-viewed', 'promotion-included', 'promotion-removed',
      'preorder-arrival', 'preorder-date-changed', 'preorders-suspended', 'preorders-allowed', 'payout-details-changed', 'withdrawal-requested', 'withdrawal-stopped', 'agreements-accepted',
      ...platformOrderActions],
  },
  targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  targetProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  targetOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'suspended'] },
  operationalStatus: { type: String, enum: ['active', 'paused'] },
  verificationStatus: { type: String, enum: ['unverified', 'verified', 'rejected'], select: false },
  moderationStatus: { type: String, enum: ['pending', 'approved', 'rejected', 'removed'] },
  // Phase 10: the platform's stated reason for a moderation decision or trust change, and the new trust value.
  reason: { type: String, trim: true, maxlength: 500 },
  trusted: { type: Boolean },
  documentKind: { type: String, enum: ['ghana-card', 'business-certificate', 'id-front', 'id-back', 'other'] },
}, { timestamps: { updatedAt: false }, versionKey: false });

schema.index({ vendorId: 1, createdAt: -1, _id: -1 });
// Phase 10 step 6: the platform moderation log reads a few actions across every seller, newest first.
schema.index({ action: 1, createdAt: -1 });

const VendorActivity = mongoose.model('VendorActivity', schema);

// GreenFarm's own orders have no seller activity log; their record goes to the platform operations log (Phase 17).
const GREENFARM_ORDER_ACTION: Record<typeof platformOrderActions[number], OperationAction> = {
  'platform-order-inspected': 'order-inspected', 'platform-order-status': 'order-status-changed',
  'platform-order-rider-notice': 'order-rider-notice', 'platform-order-handover': 'order-handover',
  'platform-delivery-assigned': 'delivery-assigned', 'platform-delivery-inspected': 'delivery-inspected',
  'platform-delivery-completed': 'delivery-completed-without-code', 'platform-order-refunded': 'order-refunded',
  'platform-order-created': 'order-created',
};

/**
 * Records authenticated platform access to an order: in the seller's activity log for an independent seller's order,
 * in the platform operations log for GreenFarm's own (Phase 17; `status` is kept there for a status change).
 * Mutations share the caller's transaction.
 */
export async function auditPlatformOrder(
  order: { _id: Types.ObjectId; vendorId?: Types.ObjectId | null; number?: unknown },
  actor: { _id: string; email: string },
  action: typeof platformOrderActions[number],
  session?: ClientSession,
  status?: string,
  reason?: string,
) {
  if (!order.vendorId || order.vendorId.equals(GREENFARM_VENDOR_ID)) {
    const label = order.number ? `#${String(order.number)}` : '';
    return recordOperation(actor, GREENFARM_ORDER_ACTION[action], { kind: 'order', id: String(order._id), label }, status, session, reason);
  }
  await VendorActivity.create([vendorData(order.vendorId).insert({
    actor: actor.email, platformActorId: actor._id, action, targetOrderId: order._id, ...(reason && { reason }),
  })], { session: session ?? null });
}

export default VendorActivity;
