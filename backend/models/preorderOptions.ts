/**
 * Pre-orders on a selling option: the stored fields and the pure rules about them. No database access here.
 *
 * Module: pre-orders. Embedded in each entry of Product.variants (models/productOptions.ts). Used by the catalogue, cart,
 * checkout and services/preorderFulfilment.ts, so they all agree on what is open, full or closed.
 *
 * Rules:
 * - An option is "in-stock" (also when the field is missing: every option from before pre-orders), "pre-order" or
 *   "unavailable". Only an in-stock option has stock that can be sold.
 * - Pre-order numbers are never stock. `reserved` counts places customers took (including those already served),
 *   `allocated` the part of it whose goods have come, `held` goods that came but aren't given to an order yet.
 *   Places left = limit - reserved. Still waiting = reserved - allocated.
 * - `round` identifies one opening. Orders keep it, so cancelling an old order can't change a later opening's numbers.
 * - `revision` goes up when the expected date changes; an order on an older revision still has to be told.
 * - Open or closed is worked out from the dates each time it is asked. Nothing depends on a timer.
 * - Dates are whole days in Ghana, which is UTC all year. A closing day counts until its last millisecond.
 */
import mongoose, { type Types } from 'mongoose';
import { preorderPolicy } from '../config/preorderPolicy.js';

export const AVAILABILITIES = ['in-stock', 'pre-order', 'unavailable'] as const;
export type Availability = typeof AVAILABILITIES[number];

const DAY = 86_400_000;
const whole = { validator: Number.isInteger, message: '{PATH} must be a whole number' };
const counter = { type: Number, default: 0, min: 0, validate: whole };

export const preorderSchema = new mongoose.Schema({
  round: { type: mongoose.Schema.Types.ObjectId, required: true },
  // One day, or the first day of a period that ends on expectedTo.
  expectedFrom: { type: Date, required: true },
  expectedTo: Date,
  opensAt: Date,
  closesAt: { type: Date, required: true },
  limit: { type: Number, required: true, min: 1, max: preorderPolicy.maxLimit, validate: whole },
  perCustomer: { type: Number, required: true, min: 1, max: preorderPolicy.maxPerCustomer, validate: whole },
  // Left out when the option's normal price applies.
  price: { type: Number, min: 0 },
  note: { type: String, trim: true, maxlength: preorderPolicy.maxNote },
  // The seller stopped taking new pre-orders; those already placed go on.
  paused: { type: Boolean, default: false },
  reserved: counter, allocated: counter, held: counter,
  revision: { type: Number, default: 1, min: 1 },
  // The revision the seller and GreenFarm were last told is overdue, so each date is reported once.
  overdueRevision: Number,
  // Why the seller last changed the date, for the customers still to be told.
  dateReason: { type: String, trim: true, maxlength: preorderPolicy.maxNote },
  // Goods were recorded as arrived: what is left once nobody waits goes on sale. Goods a cancelled order gives back
  // don't set it, so one returned bag can't end a pre-order that has just opened.
  releaseSurplus: Boolean,
}, { _id: false });

export interface Preorder {
  round: Types.ObjectId;
  expectedFrom: Date; expectedTo?: Date | null;
  opensAt?: Date | null; closesAt: Date;
  limit: number; perCustomer: number;
  price?: number | null; note?: string | null; paused?: boolean | null;
  reserved: number; allocated: number; held: number;
  revision: number; overdueRevision?: number | null;
  dateReason?: string | null; releaseSurplus?: boolean | null;
}
interface WithAvailability { availability?: string | null; preorder?: Preorder | null; stock: number; price: number; originalPrice?: number | null }

export const dayStart = (date: Date) => new Date(Math.floor(date.getTime() / DAY) * DAY);
export const dayEnd = (date: Date) => new Date(dayStart(date).getTime() + DAY - 1);

/** The option's pre-order, when it is sold that way now. */
export const preorderOf = (option: Pick<WithAvailability, 'availability' | 'preorder'>) =>
  option.availability === 'pre-order' && option.preorder ? option.preorder : null;

/** What can be bought from stock now: nothing for an option on pre-order or marked unavailable. */
export const sellableStock = (option: Pick<WithAvailability, 'availability' | 'stock'>) =>
  option.availability === 'pre-order' || option.availability === 'unavailable' ? 0 : option.stock;

export const placesLeft = (preorder: Preorder) => Math.max(0, preorder.limit - preorder.reserved);
/** Units customers are waiting for. */
export const stillWaiting = (preorder: Preorder) => Math.max(0, preorder.reserved - preorder.allocated);

export type PreorderState = 'open' | 'upcoming' | 'closed' | 'full' | 'paused';
/** Whether a customer can pre-order now, and if not, why. */
export function preorderState(preorder: Preorder, now = new Date()): PreorderState {
  if (preorder.paused) return 'paused';
  if (preorder.closesAt < now) return 'closed';
  if (preorder.opensAt && preorder.opensAt > now) return 'upcoming';
  return placesLeft(preorder) > 0 ? 'open' : 'full';
}

/** Goods are late: the last expected day is over and someone is still waiting. */
export const isOverdue = (preorder: Preorder, now = new Date()) =>
  stillWaiting(preorder) > 0 && dayEnd(preorder.expectedTo ?? preorder.expectedFrom) < now;

/** What one costs now: the pre-order price while it is on pre-order, when the seller set one. */
export const priceNow = (option: WithAvailability) => preorderOf(option)?.price ?? option.price;

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/**
 * The expected date in words, always as an estimate: "around 12 January 2027" or "between 28 December 2026 and
 * 4 January 2027". frontend/src/utils/preorders.ts has the same wording.
 */
export function expectedText(from: Date, to?: Date | null) {
  const day = (date: Date, year = true) => `${date.getUTCDate()} ${months[date.getUTCMonth()]}${year ? ` ${date.getUTCFullYear()}` : ''}`;
  if (!to || dayStart(to).getTime() === dayStart(from).getTime()) return `around ${day(from)}`;
  return `between ${day(from, from.getUTCFullYear() !== to.getUTCFullYear())} and ${day(to)}`;
}
