/**
 * One try to take an order's payment by mobile money through Paystack (services/paystack.ts). Module: delivery.
 * Since 2026-12-22 every new try is started by the rider at the door (via "door"): the rider types the customer's
 * number and network, and the customer approves Paystack's prompt with their PIN on their own phone. Tries made on the
 * customer's order page before then (via "page", or no via) are still settled the same way; no new ones can start.
 * The order's own `payment` is written only once Paystack says the money arrived; this record keeps every try, also
 * those that failed or were cancelled, so the office can follow what happened.
 *
 * States: pending (sent to Paystack, not finished; the rider can't take cash meanwhile), paid (this try paid the order),
 * failed (Paystack said it failed, or it was left unfinished), cancelled (the customer chose cash instead),
 * paid-twice (the money arrived for an order already paid or cancelled: GreenFarm refunds it), problem (Paystack says
 * paid, but not the amount or currency asked for: GreenFarm checks it).
 * Who paid and for what: the customer's name and the items (name, size, quantity, price) are copied from the order when
 * the try starts, so every try, paid or not, says it without opening the order. Paystack's dashboard shows them too.
 * Indexes: the reference is unique; at most one pending try per order (so two taps can't open two payments).
 */
import mongoose, { type InferSchemaType, type HydratedDocument } from 'mongoose';

export const MOMO_PAYMENT_STATES = ['pending', 'paid', 'failed', 'cancelled', 'paid-twice', 'problem'] as const;
export type MomoPaymentState = typeof MOMO_PAYMENT_STATES[number];

const schema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  number: { type: String, required: true, maxlength: 20, immutable: true },
  // What was asked for, in cedis and in pesewas (Paystack's unit), fixed when the try starts.
  amount: { type: Number, required: true, min: 0, immutable: true },
  pesewas: { type: Number, required: true, min: 1, immutable: true },
  // Ours, sent to Paystack, and used as the order's payment reference once paid.
  reference: { type: String, required: true, maxlength: 40, immutable: true },
  state: { type: String, enum: MOMO_PAYMENT_STATES, default: 'pending' },
  // Paystack's page for this payment, so a second tap opens the same one (order-page tries only).
  authorizationUrl: { type: String, maxlength: 500, default: '' },
  // Who started it: "door" (the rider, at the customer's door) or "page" (the customer's order page, before 2026-12-22).
  via: { type: String, enum: ['page', 'door'], default: 'page', immutable: true },
  // Door tries: the customer's number, masked (024•••••67; the full number is sent to Paystack only), and the network
  // (Paystack's provider code: mtn, vod for Telecel, atl for AirtelTigo).
  phone: { type: String, maxlength: 20, default: '', immutable: true },
  network: { type: String, enum: ['', 'mtn', 'vod', 'atl'], default: '', immutable: true },
  // What Paystack asked to show while the customer approves (its display_text), for the rider's screen.
  display: { type: String, maxlength: 300, default: '' },
  // The customer's name and the items bought, copied from the order when the try starts.
  customerName: { type: String, maxlength: 120, default: '', immutable: true },
  items: { type: [new mongoose.Schema({
    name: { type: String, maxlength: 200 }, unit: { type: String, maxlength: 60, default: '' }, quantity: { type: Number, min: 0 }, price: { type: Number, min: 0 },
  }, { _id: false })], default: [], immutable: true },
  // The rider who had the order when the try started.
  partner: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', default: null },
  // What Paystack last said: its status, its transaction ID and when the money was taken.
  paystack: { type: new mongoose.Schema({
    status: { type: String, maxlength: 40 }, id: Number, paidAt: Date, channel: { type: String, maxlength: 40 },
  }, { _id: false }), default: undefined },
  note: { type: String, maxlength: 300, default: '' },
  // A trip (services/trips.ts): one request for every part the rider brought. `order` is then the trip's first part
  // still due when the request was sent, `orders` every part it pays for, and `amount` their totals added up.
  trip: { type: mongoose.Schema.Types.ObjectId, immutable: true },
  orders: { type: [mongoose.Schema.Types.ObjectId], default: undefined, immutable: true },
}, { timestamps: true });

schema.index({ reference: 1 }, { unique: true });
schema.index({ order: 1, createdAt: -1 }); // also counts an order's door tries
schema.index({ order: 1 }, { unique: true, partialFilterExpression: { state: 'pending' }, name: 'one_pending_per_order' });
// A trip's requests: the one waiting, and the tries counted against the trip.
schema.index({ trip: 1, state: 1 }, { partialFilterExpression: { trip: { $type: 'objectId' } } });

export type MomoPaymentDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('MomoPayment', schema);
