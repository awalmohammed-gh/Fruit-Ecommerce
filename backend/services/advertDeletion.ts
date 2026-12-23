/**
 * Deleting adverts (2026-12-22): brand campaigns, Product Boosts and Official Store adverts, and brands' requests.
 * Module: promotions. Called by controllers/brandController.ts and boostController.ts. Super Admin only (the routes
 * check); a seller may only take its own finished adverts off its own list (removeFromSellerList).
 *
 * The income report adds up the adverts themselves, so an advert that was ever paid is never erased. Rules:
 * - Running, or paid and still to run: can't be deleted. It is cancelled or stopped first, so a reason is kept.
 * - Ever paid, or a payment may still arrive: hidden (`hiddenAt`). It leaves the lists; its money stays in Revenue and
 *   Finance, and it can be brought back. An unpaid campaign is cancelled at the same time, so it can't be paid.
 * - Never paid and nothing on its way: erased for good, with the pictures nothing else uses.
 * Money that arrives for a hidden advert brings it back into the list (services/boosts.ts, brandPay.ts), because
 * someone has to look at it. Deleting never sends money back.
 */
import mongoose, { type Types } from 'mongoose';
import Brand from '../models/Brand.js';
import BrandCampaign from '../models/BrandCampaign.js';
import BrandCount from '../models/BrandCount.js';
import BrandEnquiry from '../models/BrandEnquiry.js';
import { recordOperation } from '../models/PlatformOperation.js';
import UploadedFile from '../models/UploadedFile.js';
import { HttpError } from '../middleware/errors.js';
import { advertName, boostDeletion, findAdvert, kindOf, MODELS, settleBoostPayment, type Advert } from './boosts.js';
import { campaignDeletion } from './brandAdverts.js';
import { settleBrandPayment } from './brandPay.js';
import { transaction } from './orders.js';
import { discardUpload } from './uploadedFiles.js';

type Admin = { _id: string; email: string };
/** "erased": gone for good. "hidden": out of the lists, its payment record stays. */
export type Deleted = 'erased' | 'hidden';

const idOf = (id: string, message: string) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw new HttpError(404, message);
  return new mongoose.Types.ObjectId(id);
};

/** Deletes stored brand pictures that no campaign or request uses. Best effort: a file left behind harms nothing. */
async function discardPictures(urls: (string | null | undefined)[]) {
  for (const url of new Set(urls)) {
    if (!url) continue;
    const used = await BrandCampaign.exists({ $or: [{ wideImage: url }, { phoneImage: url }] }) ?? await BrandEnquiry.exists({ $or: [{ picture: url }, { phonePicture: url }] });
    if (used) continue;
    // Only files uploaded for brands: a picture given by its address may belong to something else.
    const file = await UploadedFile.findOne({ url, publicId: /^greenfarm\/brand/ }).select('publicId').lean();
    await discardUpload(file?.publicId, 'public').catch(() => undefined);
  }
}

// ---------- Brand campaigns, requests and brands ----------
export async function deleteCampaign(id: string, admin: Admin, now = new Date()): Promise<Deleted> {
  const key = idOf(id, 'Campaign not found');
  const before = await BrandCampaign.findById(key).select('tries payment').lean();
  if (!before) throw new HttpError(404, 'Campaign not found');
  // A payment that has just gone through counts. With Paystack down, the campaign is kept hidden below anyway.
  if (!before.payment) for (const { reference, status } of before.tries ?? []) if (status === 'open') await settleBrandPayment(reference, now).catch(() => undefined);
  const { result, pictures } = await transaction(async (session) => {
    const campaign = await BrandCampaign.findById(key).session(session);
    if (!campaign || campaign.hiddenAt) throw new HttpError(404, 'This campaign is already deleted');
    const result = campaignDeletion(campaign, now), keep = result === 'hidden';
    if (!result) throw new HttpError(409, 'This campaign is paid and not over yet. Cancel it first, with a reason, then delete it.');
    const brand = await Brand.findById(campaign.brand).select('name').session(session).lean();
    if (keep) {
      campaign.set({ hiddenAt: now, ...(!campaign.payment && { status: 'cancelled' }) });
      campaign.history.push({ action: 'deleted', actor: admin.email, at: now });
      await campaign.save({ session });
    } else {
      await campaign.deleteOne({ session });
      await BrandCount.deleteMany({ campaign: key }, { session });
    }
    await recordOperation(admin, 'advert-deleted', { kind: 'brand-campaign', id, label: `${brand?.name ?? 'Brand'}: ${campaign.name}` }, result, session);
    return { result, pictures: keep ? [] : [campaign.wideImage, campaign.phoneImage] };
  });
  await discardPictures(pictures);
  return result;
}
export async function restoreCampaign(id: string, admin: Admin, now = new Date()) {
  const key = idOf(id, 'Campaign not found');
  await transaction(async (session) => {
    const campaign = await BrandCampaign.findById(key).session(session);
    if (!campaign?.hiddenAt) throw new HttpError(404, 'Deleted campaign not found');
    campaign.set('hiddenAt', undefined);
    campaign.history.push({ action: 'restored', actor: admin.email, at: now });
    await campaign.save({ session });
    await recordOperation(admin, 'advert-restored', { kind: 'brand-campaign', id, label: campaign.name }, undefined, session);
  });
}
/** A request that is over (its campaign, if it was approved, stays). */
export async function deleteEnquiry(id: string, admin: Admin) {
  const enquiry = await BrandEnquiry.findOneAndDelete({ _id: idOf(id, 'Request not found'), status: { $in: ['closed', 'sent-back', 'approved'] } }).lean();
  if (!enquiry) throw new HttpError(409, 'Only a request that is closed, sent back or approved can be deleted');
  await recordOperation(admin, 'advert-deleted', { kind: 'brand', id, label: `Request from ${enquiry.company}` }, 'erased');
  await discardPictures([enquiry.picture, enquiry.phonePicture]);
}
/** A brand without any campaign, deleted ones included: those need its name. */
export async function deleteBrand(id: string, admin: Admin) {
  const key = idOf(id, 'Brand not found');
  await transaction(async (session) => {
    const brand = await Brand.findOneAndDelete({ _id: key }, { session }).lean();
    if (!brand) throw new HttpError(404, 'Brand not found');
    if (await BrandCampaign.exists({ brand: key }).session(session)) throw new HttpError(409, 'This brand has campaigns on record, so it must stay. Delete its unpaid campaigns first, or suspend the brand.');
    await recordOperation(admin, 'advert-deleted', { kind: 'brand', id, label: brand.name }, 'erased', session);
  });
}

// ---------- Product Boosts and Official Store adverts ----------

export async function deleteBoost(id: string, admin: Admin, now = new Date()): Promise<Deleted> {
  const key = idOf(id, 'Advert not found');
  let advert = await findAdvert({ _id: key }), answered = true;
  if (!advert || advert.hiddenAt) throw new HttpError(404, 'Advert not found');
  if (advert.payment.reference && ['awaiting-payment', 'failed', 'cancelled'].includes(advert.status)) {
    await settleBoostPayment(advert.payment.reference, now).catch(() => { answered = false; });
    advert = await findAdvert({ _id: key });
    if (!advert) throw new HttpError(404, 'Advert not found');
  }
  if (advert.status === 'awaiting-payment') throw new HttpError(409, 'The seller is still paying. This stops by itself within 10 minutes; delete it then.');
  const deletion = boostDeletion(advert, now);
  if (!deletion) throw new HttpError(409, 'This advert is running. Stop it first, with a reason, then delete it.');
  const model = MODELS[kindOf(advert)], keep = deletion === 'hidden' || !answered;
  // Only as it was just read: a payment that arrives in between changes the status and wins.
  const same = { _id: key, status: advert.status };
  const label = advertName(advert), was = advert.status;
  await transaction(async (session) => {
    const done = keep
      ? (await model.updateOne(same, { $set: { hiddenAt: now, ...(was === 'active' && { status: 'ended' }) }, $unset: { open: 1 } }, { session })).modifiedCount
      : (await model.deleteOne(same, { session })).deletedCount;
    if (!done) throw new HttpError(409, 'This advert has just changed. Look at it again.');
    await recordOperation(admin, 'advert-deleted', { kind: 'boost', id, label }, keep ? 'hidden' : 'erased', session);
  });
  return keep ? 'hidden' : 'erased';
}
export async function restoreBoost(id: string, admin: Admin) {
  const advert = await findAdvert({ _id: idOf(id, 'Advert not found') });
  if (!advert?.hiddenAt) throw new HttpError(404, 'Deleted advert not found');
  await transaction(async (session) => {
    await MODELS[kindOf(advert)].updateOne({ _id: advert._id }, { $unset: { hiddenAt: 1 } }, { session });
    await recordOperation(admin, 'advert-restored', { kind: 'boost', id, label: advertName(advert) }, undefined, session);
  });
}
/** A seller tidies its own list. GreenFarm still sees the advert, and the payment stays on the Earnings page. */
export async function removeFromSellerList(advert: { _id: Types.ObjectId } & Advert, now = new Date()) {
  if (advert.status === 'problem' || !boostDeletion(advert, now)) throw new HttpError(409, 'Only an advert that is over can be removed from your list');
  await MODELS[kindOf(advert)].updateOne({ _id: advert._id }, { $set: { sellerHidden: true } });
}
