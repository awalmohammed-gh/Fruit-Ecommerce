/**
 * Delivery charges for platform staff (/api/admin/delivery): list the routes, set one route's fee or whether GreenFarm
 * delivers it, remove one (/rates), work out a fee as an order would (/estimate), and switch the delivery fee on or off,
 * choose the pricing method, change the standard fee, the distance prices and the free-delivery level (/settings,
 * models/DeliverySettings.ts).
 *
 * Module: delivery administration. Routes: routes/adminRoutes.ts (delivery:read to list, delivery:write for the routes; the
 * charges in /settings are the Super Admin's alone, with the password again).
 * Model: models/DeliveryRate.ts. Used at checkout by services/deliveryFees.ts. Frontend:
 * frontend/src/pages/admin/AdminDeliveryRates.tsx.
 *
 * Audit: a rate is never deleted; removing one only marks it (models/DeliveryRate.ts). Every save records the operator's email as updatedBy and adds an entry to the
 * rate's history (fee, on or off, who, when). Saving the same fee and state again records nothing.
 * Validation: regions and towns must be on GreenFarm's lists (config/regions.ts, config/towns.ts) and a shop must exist;
 * the fee is cedis with at most two decimals, from 0 to MAX_DELIVERY_RATE. Only the fields in FIELDS are accepted.
 */
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import DeliveryRate, { areaIn, HISTORY_KEPT, MAX_DELIVERY_RATE, sellerIn, sellerPlace, townPlace, type DeliveryRateFields } from '../models/DeliveryRate.js';
import DeliverySettings, { MAX_FREE_DELIVERY_OVER, MAX_PER_KM } from '../models/DeliverySettings.js';
import Vendor from '../models/Vendor.js';
import { deliveryCharges, deliveryFeesFrom, pickupOf } from '../services/deliveryFees.js';
import { deliveryMethods, pricing, type DeliveryMethod } from '../config/pricing.js';
import { regions } from '../config/regions.js';
import { mainTown, townNamed, townNames } from '../config/towns.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import * as validate from '../middleware/validate.js';
import { recordOperation } from '../models/PlatformOperation.js';

/** A route's pickup is `seller` (one shop) or `fromRegion` (every shop there); `town` narrows `toRegion` to one town. */
const FIELDS = ['seller', 'fromRegion', 'toRegion', 'town', 'fee', 'active'];
const SETTINGS = ['feeEnabled', 'deliveryFee', 'freeDeliveryEnabled', 'freeDeliveryOver', 'method', 'distanceBase', 'distancePerKm'] as const;
/** The most routes and shops one page shows: far more than the marketplace has, so the list stays complete. */
const MOST_ROUTES = 2000, MOST_SELLERS = 1000;

/** An amount in cedis with at most two decimals. @throws 400 */
function cedis(value: unknown, max: number, what: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max || Math.round(value * 100) / 100 !== value)
    throw new HttpError(400, `Enter ${what} from 0 to ${max} cedis, with at most two decimals`);
  return value;
}
/** The charges in force in a few words, for the operations log. */
const METHOD_WORDS: Record<DeliveryMethod, (charges: { deliveryFee: number; distanceBase: number; distancePerKm: number }) => string> = {
  fixed: ({ deliveryFee }) => `Fee ${deliveryFee} for each product`,
  zone: ({ deliveryFee }) => `By route, otherwise ${deliveryFee} for each product`,
  distance: ({ distanceBase, distancePerKm }) => `${distanceBase} and ${distancePerKm} a kilometre for each product`,
};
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

function method(value: unknown): DeliveryMethod {
  if (!deliveryMethods.some((known) => known === value)) throw new HttpError(400, 'Choose how delivery fees are worked out');
  return value as DeliveryMethod;
}

/** The two ends of a route from a form or an address, checked. @throws 400 for a place or shop GreenFarm doesn't have */
async function routeFrom(input: Record<string, unknown>) {
  const { region: toRegion, town } = { region: region(input.toRegion, 'delivery'), town: input.town ?? '' };
  if (typeof town !== 'string' || (town && !townNamed(toRegion, town))) throw new HttpError(400, `Choose a town in ${toRegion}`);
  if (!input.seller) return { seller: null, fromRegion: region(input.fromRegion, 'pickup'), toRegion, town };
  if (input.fromRegion) throw new HttpError(400, 'Choose one shop or a whole region, not both');
  const seller = await Vendor.findById(validate.id(input.seller, 'Shop')).select('name administration.region administration.city').lean();
  if (!seller) throw new HttpError(400, 'Choose where orders are collected');
  return { seller, fromRegion: null, toRegion, town };
}

type SavedRate = DeliveryRateFields & { _id: mongoose.Types.ObjectId };
/** A rate as staff see it: both ends in words, fee, state and its recent history, newest first. `names`: the shops' names. */
function shown(rate: SavedRate, names: Map<string, string>) {
  const { _id, fee, active, updatedBy, updatedAt } = rate, id = sellerIn(rate.fromRegion), { region: toRegion, town } = areaIn(rate.toRegion);
  return {
    _id, seller: id ? { _id: id, name: names.get(id) ?? 'A shop that has left' } : null, fromRegion: id ? null : rate.fromRegion, toRegion, town,
    fee, active, updatedBy, updatedAt, history: [...rate.history].reverse(),
  };
}
/** A shop's name on this page: GreenFarm's own store is named apart, so nobody takes it for the whole of GreenFarm. */
const shopName = (shop: { _id: mongoose.Types.ObjectId; name: string }) => shop._id.equals(GREENFARM_VENDOR_ID) ? 'GreenFarm (Main Store)' : shop.name;
/** The names of the shops these rates are for. */
async function shopNames(rates: { fromRegion: string }[]) {
  const ids = [...new Set(rates.map((rate) => sellerIn(rate.fromRegion)).filter((id) => id !== null))];
  const shops = ids.length ? await Vendor.find({ _id: { $in: ids } }).select('name').lean() : [];
  return new Map(shops.map((shop) => [String(shop._id), shopName(shop)]));
}
/** A route in words, for the operations log: "Ama's Farm to Madina, Greater Accra". */
const routeWords = (rate: SavedRate, names: Map<string, string>) => {
  const { seller, fromRegion, toRegion, town } = shown(rate, names);
  return `${seller?.name ?? fromRegion} to ${town ? `${town}, ` : ''}${toRegion}`;
};
/** Adds one entry to a rate's history, keeping the newest. */
function remember(rate: InstanceType<typeof DeliveryRate>, by: string) {
  rate.updatedBy = by;
  rate.history.push({ fee: rate.fee, active: rate.active, ...(rate.removed && { removed: true }), by, at: new Date() });
  if (rate.history.length > HISTORY_KEPT) rate.history.splice(0, rate.history.length - HISTORY_KEPT);
}

/** Saves a rate; refused when someone else changed (or added) the same route in the meantime, so no change is lost. */
const saveRate = (rate: InstanceType<typeof DeliveryRate>) => rate.save().catch((error: unknown) => {
  if (error instanceof mongoose.Error.VersionError || (error as { code?: number }).code === 11000) throw new HttpError(409, 'Someone else changed this route just now. Reload the page and try again.');
  throw error;
});

export const deliveryRateController = {
  /**
   * GET: every route, the newest change first, plus what applies without one (the charges), GreenFarm's store region, and
   * the choices for the form: the regions, their towns, and the open shops (GreenFarm's own first).
   */
  list: async (_req: Request, res: Response) => {
    const [rates, settings, shops] = await Promise.all([
      DeliveryRate.find({ removed: { $ne: true } }).sort({ updatedAt: -1, _id: -1 }).limit(MOST_ROUTES).lean(),
      shownSettings(),
      Vendor.find({ status: 'approved', _id: { $ne: GREENFARM_VENDOR_ID } }).sort({ name: 1 }).limit(MOST_SELLERS).select('name administration.region').lean(),
    ]);
    const names = await shopNames(rates);
    res.json({
      rates: rates.map((rate) => shown(rate, names)), regions, towns: townNames, settings,
      sellers: [{ _id: GREENFARM_VENDOR_ID, name: shopName({ _id: GREENFARM_VENDOR_ID, name: '' }), region: pricing.storeRegion },
        ...shops.map((shop) => ({ _id: shop._id, name: shop.name, region: shop.administration?.region ?? null }))],
      defaults: { deliveryFee: settings.deliveryFee, freeDeliveryOver: settings.freeDeliveryOver, storeRegion: pricing.storeRegion, currency: pricing.currency },
    });
  },
  /**
   * PUT: changes the charges that apply everywhere. Body: { feeEnabled, deliveryFee, freeDeliveryEnabled,
   * freeDeliveryOver, version }, all required (version: the one the page was given, null when never saved; another one
   * means someone saved in between, and is refused), and { method, distanceBase, distancePerKm }, kept as they are when
   * left out. The fee is for each product. New quotes and orders use them at once;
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
      method: req.body.method === undefined ? current.method : method(req.body.method),
      distanceBase: req.body.distanceBase === undefined ? current.distanceBase : cedis(req.body.distanceBase, MAX_DELIVERY_RATE, 'a starting fee'),
      distancePerKm: req.body.distancePerKm === undefined ? current.distancePerKm : cedis(req.body.distancePerKm, MAX_PER_KM, 'a price for each kilometre'),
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
      label: `${METHOD_WORDS[values.method](values)}, free delivery ${freeDeliveryEnabled ? `over ${values.freeDeliveryOver}` : 'off'}` }, feeEnabled ? 'fee on' : 'fee off');
    res.json({ message: feeEnabled ? 'Delivery charges updated' : 'Delivery is now free on every order', settings: await shownSettings() });
  },
  /**
   * PUT: creates or changes one route. Body: { seller | fromRegion, toRegion, town?, fee, active? }. A route removed before
   * comes back, with its history.
   * @returns 200 { message, rate }. 400 for an unknown place or shop, a bad fee or an extra field; 409 when someone else
   * saved the same route meanwhile. Writes: DeliveryRate (one document, by its unique route index), the operations log.
   */
  save: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    if (Object.keys(req.body).some((key) => !FIELDS.includes(key))) throw new HttpError(400, 'This form contains a field you cannot change');
    const { seller, fromRegion: from, toRegion: to, town } = await routeFrom(req.body);
    const fee = cedis(req.body.fee, MAX_DELIVERY_RATE, 'a delivery fee');
    const active = req.body.active === undefined ? true : req.body.active;
    if (typeof active !== 'boolean') throw new HttpError(400, 'Choose whether GreenFarm delivers this route');
    const fromRegion = seller ? sellerPlace(seller._id) : from, toRegion = town ? townPlace(to, town) : to;
    const existing = await DeliveryRate.findOne({ fromRegion, toRegion }), current = existing && !existing.removed;
    const names = new Map(seller ? [[String(seller._id), shopName(seller)]] : []);
    if (current && existing.fee === fee && existing.active === active) return void res.json({ message: 'Nothing changed', rate: shown(existing, names) });
    const rate = existing ?? new DeliveryRate({ fromRegion, toRegion, fee, active, updatedBy: req.admin.email });
    rate.set({ fee, active, removed: false });
    remember(rate, req.admin.email);
    await saveRate(rate);
    await recordOperation(req.admin, 'delivery-rate-saved', { kind: 'delivery-rate', id: String(rate._id), label: `${routeWords(rate, names)}: ${fee}` }, active ? 'active' : 'off');
    res.json({ message: current ? 'Delivery rate updated' : 'Delivery rate added', rate: shown(rate, names) });
  },
  /**
   * DELETE /rates/:id : removes a route. Orders on it follow the next route that fits, or the standard fee; the record and
   * its history are kept. @returns 200 { message }. 404 when it isn't on the list (any more).
   * Writes: DeliveryRate, the operations log.
   */
  remove: async (req: Request, res: Response) => {
    const rate = await DeliveryRate.findOne({ _id: validate.id(req.params.id, 'Route'), removed: { $ne: true } });
    if (!rate) throw new HttpError(404, 'This route has already been removed');
    rate.removed = true;
    remember(rate, req.admin.email);
    await saveRate(rate);
    await recordOperation(req.admin, 'delivery-rate-saved', { kind: 'delivery-rate', id: String(rate._id), label: routeWords(rate, await shopNames([rate])) }, 'removed');
    res.json({ message: 'Delivery route removed' });
  },
  /**
   * GET /estimate?seller=|fromRegion=&toRegion=&town=&method= : what one product costs to deliver there now, by the same
   * rules as an order; `method` tries another pricing method without changing anything.
   * @returns 200 { estimate: { fee, available, km, route, method } } (route: the _id of the saved route that decided).
   */
  estimate: async (req: Request, res: Response) => {
    const [{ seller, fromRegion, toRegion, town }, saved] = await Promise.all([routeFrom(req.query), deliveryCharges()]);
    const charges = { ...saved, method: req.query.method === undefined ? saved.method : method(req.query.method) };
    const pickup = seller ? pickupOf(seller._id, seller) : { seller: null, region: fromRegion, town: mainTown(fromRegion!) };
    const [answer] = await deliveryFeesFrom([pickup], { region: toRegion, city: town }, charges);
    const { fee, available, km, route } = answer!;
    res.json({ estimate: { fee, available, km, route, method: charges.method } });
  },
};
