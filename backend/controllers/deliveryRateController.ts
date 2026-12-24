/**
 * Delivery charges for platform staff (/api/admin/delivery): list the rates, set one route's fee or whether GreenFarm
 * delivers it (/rates), and switch the delivery fee on or off, change the default fee and the free-delivery level
 * (/settings, models/DeliverySettings.ts).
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
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import DeliveryRate, { HISTORY_KEPT, MAX_DELIVERY_RATE } from '../models/DeliveryRate.js';
import DeliverySettings, { MAX_FREE_DELIVERY_OVER } from '../models/DeliverySettings.js';
import { deliveryCharges } from '../services/deliveryFees.js';
import { pricing } from '../config/pricing.js';
import { regions } from '../config/regions.js';
import { HttpError } from '../middleware/errors.js';
import * as validate from '../middleware/validate.js';
import { recordOperation } from '../models/PlatformOperation.js';

const FIELDS = ['fromRegion', 'toRegion', 'fee', 'active'];
const SETTINGS = ['feeEnabled', 'deliveryFee', 'freeDeliveryEnabled', 'freeDeliveryOver', 'extraPickupFee'] as const;

/** An amount in cedis with at most two decimals. @throws 400 */
function cedis(value: unknown, max: number, what: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max || Math.round(value * 100) / 100 !== value)
    throw new HttpError(400, `Enter ${what} from 0 to ${max} cedis, with at most two decimals`);
  return value;
}
const changedMeanwhile = () => new HttpError(409, 'Someone else changed the delivery fee just now. Reload the page and try again.');
/** The charges as staff see them: the values in force, who last changed them and the recent history, newest first. */
async function shownSettings() {
  // Tax has its own page (Finance), so it is left out here.
  const [{ taxRate: _tax, ...charges }, saved] = await Promise.all([deliveryCharges(), DeliverySettings.findById('delivery').lean()]);
  return { ...charges, version: saved?.__v ?? null, updatedBy: saved?.updatedBy ?? null, updatedAt: saved?.updatedAt ?? null, history: [...(saved?.history ?? [])].reverse() };
}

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
    const [rates, settings] = await Promise.all([
      DeliveryRate.find().sort({ fromRegion: 1, toRegion: 1 }).limit(regions.length * regions.length).lean(),
      shownSettings(),
    ]);
    res.json({
      rates: rates.map(shown), regions, settings,
      defaults: { deliveryFee: settings.deliveryFee, freeDeliveryOver: settings.freeDeliveryOver, storeRegion: pricing.storeRegion, currency: pricing.currency },
    });
  },
  /**
   * PUT: changes the charges that apply everywhere. Body: { feeEnabled, deliveryFee, freeDeliveryEnabled,
   * freeDeliveryOver, version }, all required (version: the one the page was given, null when never saved; another one
   * means someone saved in between, and is refused), and extraPickupFee (what a trip costs for each seller after the
   * first; left out, it stays as it is). New quotes and orders use them at once;
   * placed orders keep their fee.
   * @returns 200 { message, settings }. 400 for a bad amount or an extra field; 409 when someone else saved meanwhile.
   * Writes: DeliverySettings (one document), with a history entry, and the operations log.
   */
  saveSettings: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    if (Object.keys(req.body).some((key) => key !== 'version' && !SETTINGS.some((field) => field === key))) throw new HttpError(400, 'This form contains a field you cannot change');
    const { feeEnabled, freeDeliveryEnabled } = req.body;
    if (typeof feeEnabled !== 'boolean') throw new HttpError(400, 'Choose whether customers pay for delivery');
    if (typeof freeDeliveryEnabled !== 'boolean') throw new HttpError(400, 'Choose whether larger orders are delivered free');
    const saved = await DeliverySettings.findById('delivery');
    if (req.body.version !== (saved?.__v ?? null)) throw changedMeanwhile();
    const current = await deliveryCharges();
    const values = {
      feeEnabled, deliveryFee: cedis(req.body.deliveryFee, MAX_DELIVERY_RATE, 'a delivery fee'),
      freeDeliveryEnabled, freeDeliveryOver: cedis(req.body.freeDeliveryOver, MAX_FREE_DELIVERY_OVER, 'a free-delivery level'),
      extraPickupFee: req.body.extraPickupFee === undefined ? current.extraPickupFee ?? 0 : cedis(req.body.extraPickupFee, MAX_DELIVERY_RATE, 'a charge for each extra seller'),
    };
    if (SETTINGS.every((key) => current[key] === values[key])) return void res.json({ message: 'Nothing changed', settings: await shownSettings() });
    const by = req.admin.email;
    const settings = saved ?? new DeliverySettings({ _id: 'delivery', ...values, updatedBy: by });
    settings.set({ ...values, updatedBy: by });
    settings.history.push({ ...values, by, at: new Date() });
    if (settings.history.length > HISTORY_KEPT) settings.history.splice(0, settings.history.length - HISTORY_KEPT);
    // The version check (or the _id, the first time) refuses a save over someone else's, so no change is lost.
    await settings.save().catch((error: unknown) => {
      if (error instanceof mongoose.Error.VersionError || (error as { code?: number }).code === 11000) throw changedMeanwhile();
      throw error;
    });
    await recordOperation(req.admin, 'delivery-settings-saved', { kind: 'delivery-settings', id: 'delivery',
      label: `Fee ${values.deliveryFee}, extra seller ${values.extraPickupFee}, free delivery ${freeDeliveryEnabled ? `over ${values.freeDeliveryOver}` : 'off'}` }, feeEnabled ? 'fee on' : 'fee off');
    res.json({ message: feeEnabled ? 'Delivery charges updated' : 'Delivery is now free on every order', settings: await shownSettings() });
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
    const fee = cedis(req.body.fee, MAX_DELIVERY_RATE, 'a delivery fee');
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
