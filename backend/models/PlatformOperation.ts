/**
 * Platform operations log (Phase 17). Module: platform administration.
 * What a GreenFarm administrator did, or opened, outside the seller area: customer accounts, GreenFarm's own catalogue
 * and orders, categories, selling units, product types, storefront content, delivery partners, delivery charges, rider cash, finance (percentages, tax, payments to sellers) and broadcasts. Decisions about
 * independent sellers keep their record in VendorActivity and administrator accounts in PlatformAccessEvent; together
 * the three give every privileged action a record of who did it. Read through the audit log (services/auditLog.ts,
 * kind "operations"). Written only by recordOperation below, never from a request body.
 *
 * A record names the operator (email and account ID), the action, what it was about (subject: kind, ID and a short
 * label such as a product or category name or an order number), the new status for status changes, and the reason where
 * one is required. Never a
 * customer's name or contact details, credentials, codes or message text: a customer is recorded by account ID only.
 * Records are kept (no expiry), like the seller activity log.
 */
import mongoose, { type ClientSession } from 'mongoose';

export const OPERATION_ACTIONS = [
  'customer-viewed', 'customer-status-changed',
  'catalogue-product-created', 'catalogue-product-updated', 'catalogue-product-deleted',
  'preorder-arrival', 'preorder-date-changed',
  'category-created', 'category-updated', 'category-deleted',
  'content-saved', 'banner-created', 'banner-updated', 'banner-status-changed', 'banner-deleted',
  'partner-application-reviewed', 'partner-activation-code-issued',
  'order-created', 'order-inspected', 'order-status-changed', 'order-rider-notice', 'order-handover', 'delivery-assigned', 'delivery-over-cash-limit', 'delivery-inspected',
  'delivery-completed-without-code', 'rider-cash-hand-in', 'mobile-money-checked', 'rider-payment-settings-saved',
  'rider-shortage-settled', 'order-refunded', 'finance-settings-saved', 'commission-rate-saved',
  'seller-payout-started', 'seller-payout-approved', 'seller-payout-paid', 'seller-payout-cancelled', 'seller-charge-approved', 'seller-charge-declined', 'seller-withdrawal-refused', 'seller-correction-added', 'seller-agreement-reminder',
  'delivery-rate-saved', 'delivery-settings-saved', 'selling-unit-saved', 'subcategory-saved', 'product-type-saved', 'broadcast-sent',
  'brand-enquiry-updated', 'brand-saved', 'brand-status-changed', 'brand-campaign-saved', 'brand-campaign-status', 'brand-payment-confirmed', 'brand-payment-undone', 'brand-prices-saved', 'advert-deleted', 'advert-restored',
  'boost-settings-saved', 'boost-flyer-saved', 'boost-stopped',
] as const;
export type OperationAction = typeof OPERATION_ACTIONS[number];
export const OPERATION_SUBJECTS = ['customer', 'product', 'category', 'content', 'banner', 'partner', 'order', 'delivery-rate', 'delivery-settings', 'rider-payments', 'selling-unit', 'subcategory', 'product-type', 'broadcast', 'finance', 'seller', 'brand', 'brand-campaign', 'boost'] as const;
export type OperationSubject = { kind: typeof OPERATION_SUBJECTS[number]; id: string; label?: string | undefined };

const schema = new mongoose.Schema({
  actorEmail: { type: String, required: true, maxlength: 254 },
  // The super admin is "admin"; a managed operator's account ID stays stable across email changes.
  actorId: { type: String, required: true, maxlength: 40 },
  action: { type: String, enum: OPERATION_ACTIONS, required: true },
  subject: {
    kind: { type: String, enum: OPERATION_SUBJECTS, required: true },
    id: { type: String, required: true, maxlength: 60 },
    label: { type: String, trim: true, maxlength: 120, default: '' },
  },
  // The new state for a status change (a customer's "active"/"inactive", a partner's "Approved", a banner's "shown").
  status: { type: String, trim: true, maxlength: 40 },
  // Why, for a cash difference, a mobile money payment that wasn't found, or a delivery completed without the code.
  reason: { type: String, trim: true, maxlength: 300 },
}, { timestamps: { updatedAt: false }, versionKey: false });

// The audit log reads newest first, across every operator.
schema.index({ createdAt: -1, _id: -1 });

const PlatformOperation = mongoose.model('PlatformOperation', schema);
export default PlatformOperation;

/**
 * Records one platform operation. Pass the business transaction's session so a rollback leaves no record behind.
 * @param admin the signed-in operator (req.admin).
 */
export async function recordOperation(admin: { _id: string; email: string }, action: OperationAction, subject: OperationSubject,
  status?: string | undefined, session?: ClientSession | undefined, reason?: string | undefined) {
  await PlatformOperation.create([{
    actorEmail: admin.email, actorId: String(admin._id), action,
    subject: { kind: subject.kind, id: String(subject.id), label: (subject.label ?? '').slice(0, 120) },
    ...(status && { status: status.slice(0, 40) }), ...(reason && { reason }),
  }], { session: session ?? null });
}
