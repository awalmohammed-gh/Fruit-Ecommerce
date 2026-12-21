/**
 * Delivery assignments: one partner's attempt at one order, its status and history. Module: delivery.
 * Used by services/delivery.ts (assigning, recording each step), the rider API (controllers/deliveryController.ts)
 * and platform delivery management (controllers/deliveryAdminController.ts).
 * Phase 16: indexes are chosen from measured queries (backend/DATABASE_INDEXES.md); each says what it serves.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';

export const DELIVERY_STATUSES = ['Assigned', 'Accepted', 'Picked Up', 'On The Way', 'Delivered', 'Failed Delivery', 'Declined', 'Reassigned', 'Cancelled'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
// Still with the partner. Everything else is a final state.
export const OPEN_DELIVERY_STATUSES: DeliveryStatus[] = ['Assigned', 'Accepted', 'Picked Up', 'On The Way'];
export const FAILURE_REASONS = ['Customer unreachable', 'Wrong or incomplete address', 'Customer refused delivery', 'Customer asked to reschedule', 'Vehicle problem', 'Other'] as const;

/**
 * One partner's attempt at delivering one order. Reassigning closes the current record and opens a new one,
 * so an order keeps a trace of everyone who handled it.
 */
const schema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
  deliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', required: true },
  assignedBy: { type: String, required: true },
  assignedAt: { type: Date, default: Date.now },
  status: { type: String, enum: DELIVERY_STATUSES, default: 'Assigned' },
  // True while the partner still holds the delivery.
  active: { type: Boolean, default: true },
  notes: { type: String, trim: true, default: '', maxlength: 500 },
  failureReason: { type: String, default: '' },
  history: [{
    _id: false,
    status: { type: String, enum: DELIVERY_STATUSES, required: true },
    note: { type: String, default: '' },
    by: { type: String, enum: ['management', 'partner'], required: true },
    at: { type: Date, default: Date.now },
  }],
  completedAt: { type: Date, default: null },
  // When this rider entered the customer's right code at the door (after the customer checked the items). Only then can
  // the customer pay, and a delivery paid by mobile money after it finishes by itself (services/delivery.ts).
  codeCheckedAt: { type: Date, default: null },
}, { timestamps: true });

// An order can only be with one partner at a time.
schema.index({ order: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'one_active_assignment_per_order' });
schema.index({ deliveryPartner: 1, active: 1, assignedAt: -1 });
// Admin delivery assignments, newest change first, by status group or every status (Phase 16: _id completes the
// page's sort order). Also the failed-attempt and under-way counts of the platform overview.
schema.index({ status: 1, updatedAt: -1, _id: -1 });
// A partner's assignments in one status by completion time: delivered count and "delivered today" (Phase 16).
schema.index({ deliveryPartner: 1, status: 1, completedAt: -1 });
// Live changes (services/liveChanges.ts): the newest change to any delivery (admins) or to one rider's deliveries. Each check is read from the index alone.
schema.index({ updatedAt: -1 });
schema.index({ deliveryPartner: 1, updatedAt: -1 });

export type AssignmentDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('DeliveryAssignment', schema);
