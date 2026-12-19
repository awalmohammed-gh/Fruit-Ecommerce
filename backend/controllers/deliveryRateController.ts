/**
 * Delivery rates for platform staff (/api/admin/delivery/rates): list them, and set one route's fee or whether
 * GreenFarm delivers it.
 *
 * Module: delivery administration. Routes: routes/adminRoutes.ts (delivery:read to list, delivery:write to change).
 * Model: models/DeliveryRate.ts. Used at checkout by services/deliveryFees.ts. Frontend:
 * frontend/src/pages/admin/AdminDeliveryRates.tsx.
 *
 * Audit: a rate is never deleted. Every save records the operator's email as updatedBy and adds an entry to the
 * rate's history (fee, on or off, who, when). Saving the same fee and state again records nothing.
 * Validation: both regions must be Ghana regions (config/regions.ts); the fee is cedis with at most two decimals,
 * from 0 to MAX_DELIVERY_RATE. Only these four fields are accepted.
 */
import type { Request, Response } from 'express';
import DeliveryRate, { HISTORY_KEPT, MAX_DELIVERY_RATE } from '../models/DeliveryRate.js';
import { pricing } from '../config/pricing.js';
import { regions } from '../config/regions.js';
import { HttpError } from '../middleware/errors.js';
import * as validate from '../middleware/validate.js';
import { recordOperation } from '../models/PlatformOperation.js';

const FIELDS = ['fromRegion', 'toRegion', 'fee', 'active'];

function region(value: unknown, label: string) {
  if (typeof value !== 'string' || !regions.includes(value)) throw new HttpError(400, `Choose the ${label} region`);
  return value;
}

/** A rate as staff see it: the route, fee, state and its recent history, newest first. */
function shown(rate: InstanceType<typeof DeliveryRate> | Record<string, unknown>) {
  const { __v: _version, ...fields } = 'toObject' in rate && typeof rate.toObject === 'function' ? rate.toObject() : rate as Record<string, unknown>;
  return { ...fields, history: [...((fields.history as unknown[]) ?? [])].reverse() };
}

export const deliveryRateController = {
  /**
   * GET: every rate, plus what applies without one (the default fee), the free-delivery level, GreenFarm's store
   * region and the region list for the form.
   */
  list: async (_req: Request, res: Response) => {
    const rates = await DeliveryRate.find().sort({ fromRegion: 1, toRegion: 1 }).limit(regions.length * regions.length).lean();
    res.json({
      rates: rates.map(shown), regions,
      defaults: { deliveryFee: pricing.deliveryFee, freeDeliveryOver: pricing.freeDeliveryOver, storeRegion: pricing.storeRegion, currency: pricing.currency },
    });
  },
  /**
   * PUT: creates or changes the rate for one route. Body: { fromRegion, toRegion, fee, active }.
   * @returns 200 { message, rate }. 400 for an unknown region, a bad fee or an extra field.
   * Writes: DeliveryRate (one document, by its unique route index), with a history entry.
   */
  save: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    if (Object.keys(req.body).some((key) => !FIELDS.includes(key))) throw new HttpError(400, 'This form contains a field you cannot change');
    const fromRegion = region(req.body.fromRegion, 'pickup');
    const toRegion = region(req.body.toRegion, 'delivery');
    const fee = req.body.fee;
    if (typeof fee !== 'number' || !Number.isFinite(fee) || fee < 0 || fee > MAX_DELIVERY_RATE || Math.round(fee * 100) / 100 !== fee)
      throw new HttpError(400, `Enter a delivery fee from 0 to ${MAX_DELIVERY_RATE} cedis, with at most two decimals`);
    const active = req.body.active === undefined ? true : req.body.active;
    if (typeof active !== 'boolean') throw new HttpError(400, 'Choose whether GreenFarm delivers this route');
    const by = req.admin.email;
    const existing = await DeliveryRate.findOne({ fromRegion, toRegion });
    if (existing && existing.fee === fee && existing.active === active) return void res.json({ message: 'Nothing changed', rate: shown(existing) });
    // One write, conditional on the version read, so two staff saving at once can't lose one history entry.
    const rate = existing ?? new DeliveryRate({ fromRegion, toRegion, fee, active, updatedBy: by });
    rate.fee = fee;
    rate.active = active;
    rate.updatedBy = by;
    rate.history.push({ fee, active, by, at: new Date() });
    if (rate.history.length > HISTORY_KEPT) rate.history.splice(0, rate.history.length - HISTORY_KEPT);
    await rate.save();
    await recordOperation(req.admin, 'delivery-rate-saved', { kind: 'delivery-rate', id: String(rate._id), label: `${fromRegion} to ${toRegion}: ${fee}` },
      active ? 'active' : 'off');
    res.json({ message: existing ? 'Delivery rate updated' : 'Delivery rate added', rate: shown(rate) });
  },
};
