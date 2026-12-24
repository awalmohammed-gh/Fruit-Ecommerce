/**
 * A brand pays for its approved advert, and carries it on, from its private page (2026-12-22).
 * Module: brand advertising (BRAND_ADVERTISING.md). Called by controllers/brandController.ts (the page), momoController.ts
 * (Paystack's notices) and the servers' 15-minute sweep (remindBrands). The link: services/brandEmails.ts.
 *
 * Rules:
 * - The code in the link is the only way in; it opens one advert. The price always comes from the advert.
 * - The brand pays on Paystack's own page. A notice or a returning browser proves nothing: the payment is always read
 *   back from Paystack, and must be the advert's exact price in GHS with our reference. Recorded once, in a transaction.
 * - Paid: the advert shows by itself on its start; if that has passed, it starts now and keeps all its days.
 * - Not paid by `payBy`: its place is free for others. The brand may still pay while there is room, and starting a
 *   payment keeps the place for HOLD, so nobody takes it while the brand is typing its PIN.
 * - Money that arrives twice, or for an advert that was cancelled or changed price, is never added: the office is told.
 * - Renewing makes a new advert with the same, already approved pictures and link, at the package's price now. It is paid
 *   like any other; nothing is ever taken by itself. An advert agreed by hand (no package) is renewed by hand.
 */
import { randomBytes } from 'node:crypto';
import BrandCampaign, { MAX_PAY_TRIES, type BrandCampaignDocument, type BrandCampaignFields } from '../models/BrandCampaign.js';
import type { Types } from 'mongoose';
import { HttpError } from '../middleware/errors.js';
import { bodyObject } from '../middleware/validate.js';
import { brandEmailsOn, emailBrand, payCode, payLink, payPage, readPayCode } from './brandEmails.js';
import { askToPay, campaignState, contactOf, markPaid, moment, PAY_DAYS } from './brandAdverts.js';
import { brandSettings, checkRoom, DAY } from './brandSettings.js';
import { notifyAdmin } from './notifications.js';
import { transaction } from './orders.js';
import { openCheckout, paystackOn, verifyTransaction } from './paystack.js';
import { sameId } from '../config/filledIndex.js';

/** Paystack references for adverts: GF-BRD, the advert's last 8 characters, then 10 random hex characters. */
export const BRAND_REFERENCE = /^GF-BRD[A-F0-9]{8}-[A-F0-9]{10}$/;
const HOLD = 30 * 60_000;
/** An unfinished payment page is used again for this long, so two open pages can't both be paid. */
const REUSE = DAY;
/** The brand is told this long before the end, and may carry on until this long after it. */
const REMIND = 3 * DAY, RENEW_AFTER = 30 * DAY;

type Row = Omit<BrandCampaignFields, 'brand'> & { _id: Types.ObjectId; brand: { _id: Types.ObjectId; name: string; status: string } | null };
/** Paystack's own message speaks of paying a rider in cash. */
const unreachable = (error: unknown): never => {
  throw error instanceof HttpError && error.status === 502 ? new HttpError(502, "Online payment isn't working right now. Please try again in a minute, or call us.") : error;
};
const GONE = "This link isn't right. Open the link in our email again, or call us.";
async function read(code: unknown) {
  const id = readPayCode(code);
  const row = id && await BrandCampaign.findById(id).populate('brand', 'name status').lean<Row>();
  if (!row) throw new HttpError(404, GONE);
  return { ...row, tries: row.tries ?? [] }; // campaigns saved before online payment existed have none
}
const codeOf = (body: unknown) => { bodyObject(body); return body.code; };

/** What carrying on would cost and when it would start, or null when it can't be done here. */
async function renewal(row: Row, now: Date) {
  if (!row.payment || row.hiddenAt || row.status !== 'approved' || row.brand?.status !== 'active' || !row.package || row.startsAt > now || row.endsAt.getTime() + RENEW_AFTER < now.getTime()) return null;
  const pack = (await brandSettings()).packages.find((entry) => entry.key === row.package);
  return pack?.active && pack.price > 0 ? { pack, startsAt: row.endsAt > now ? row.endsAt : now } : null;
}

/** The private page. Asks Paystack first about a payment that was started. */
export async function payView(body: unknown, now = new Date()) {
  const code = codeOf(body);
  let row = await read(code);
  const open = row.payment ? [] : row.tries.filter((entry) => entry.status === 'open');
  if (open.length && paystackOn()) {
    for (const { reference } of open) await settleBrandPayment(reference, now).catch(() => undefined); // Paystack down: shown as not paid yet
    row = await read(code);
  }
  const next = await BrandCampaign.findOne({ renews: sameId(row._id) }).select('_id').lean(), again = next ? null : await renewal(row, now);
  return {
    brand: row.brand?.name ?? '', packageName: row.packageName, places: row.places, wideImage: row.wideImage, phoneImage: row.phoneImage, alt: row.alt,
    startsAt: row.startsAt, endsAt: row.endsAt, price: row.price, payBy: row.payBy ?? null, state: campaignState(row, row.brand?.status ?? 'suspended', now),
    paid: !!row.payment, started: !row.payment && row.tries.some((entry) => entry.status === 'open'), online: paystackOn(),
    renew: again && { price: again.pack.price, days: again.pack.days, startsAt: again.startsAt }, next: next && payCode(next._id),
  };
}

/** Starts a payment, or goes on with the unfinished one. Gives the address of Paystack's page. */
export async function startPay(body: unknown, now = new Date()) {
  const row = await read(codeOf(body));
  if (!paystackOn()) throw new HttpError(503, "Paying online isn't open yet. Please call us to pay.");
  for (const { reference, status } of row.tries) if (status === 'open' && !row.payment) await settleBrandPayment(reference, now).catch(unreachable);
  const reference = `GF-BRD${String(row._id).slice(-8).toUpperCase()}-${randomBytes(5).toString('hex').toUpperCase()}`;
  const { url, price, contact } = await transaction(async (session) => {
    const campaign = await BrandCampaign.findById(row._id).session(session);
    if (!campaign) throw new HttpError(404, GONE);
    if (campaign.payment) throw new HttpError(409, 'This advert is already paid. Thank you.');
    if (campaign.status !== 'approved' || row.brand?.status !== 'active') throw new HttpError(409, "This advert can't be paid right now. Please call us.");
    if (campaign.payBy && campaign.payBy <= now) await checkRoom(fromNow(campaign, now), session, 'Another brand has taken this place. Nothing was charged. Please call us to choose other days.');
    if (campaign.payBy) campaign.payBy = new Date(Math.max(campaign.payBy.getTime(), now.getTime() + HOLD));
    const open = campaign.tries.findLast((entry) => entry.status === 'open' && !!entry.url && entry.at.getTime() > now.getTime() - REUSE);
    if (!open) {
      if (campaign.tries.length >= MAX_PAY_TRIES) throw new HttpError(409, 'Too many payments were started. Please call us to pay.');
      campaign.tries.push({ reference, status: 'open', at: now });
    }
    await campaign.save({ session });
    return { url: open?.url, price: campaign.price, contact: await contactOf(campaign, session) };
  });
  if (url) return { url };
  const page = payPage();
  try {
    const opened = await openCheckout({
      email: contact.email, amount: Math.round(price * 100), reference, ...(page && { callback_url: page }),
      metadata: { advertId: String(row._id), custom_fields: [{ display_name: 'For', variable_name: 'for', value: `Brand advert: ${row.brand?.name ?? ''}, ${row.packageName || row.name}`.slice(0, 200) }] },
    });
    await BrandCampaign.updateOne({ _id: row._id, 'tries.reference': reference }, { $set: { 'tries.$.url': opened } });
    return { url: opened };
  } catch (error) {
    await BrandCampaign.updateOne({ _id: row._id, 'tries.reference': reference }, { $set: { 'tries.$.status': 'failed' } });
    return unreachable(error);
  }
}
/** The same advert with the days it would really have if it were paid now. */
function fromNow(campaign: BrandCampaignDocument, now: Date) {
  const startsAt = campaign.startsAt > now ? campaign.startsAt : now;
  return { _id: campaign._id, places: campaign.places, category: campaign.category, startsAt, endsAt: new Date(startsAt.getTime() + campaign.endsAt.getTime() - campaign.startsAt.getTime()) };
}

/**
 * Brings one online payment up to date with Paystack (its notice, or the page asking).
 * @returns the payment's status afterwards, or null when no advert has this reference.
 */
export async function settleBrandPayment(reference: string, now = new Date()) {
  const known = await BrandCampaign.findOne({ 'tries.reference': reference }).select('tries').lean();
  const before = known?.tries.find((entry) => entry.reference === reference);
  if (!known || !before) return null;
  if (before.status === 'paid' || before.status === 'problem') return before.status;
  const found = await verifyTransaction(reference);
  if (found?.status !== 'success') {
    // "abandoned" only means not finished yet: the brand may still pay on the same page.
    if (!found || !['failed', 'reversed'].includes(found.status)) return before.status;
    await BrandCampaign.updateOne({ _id: known._id, tries: { $elemMatch: { reference, status: 'open' } } }, { $set: { 'tries.$.status': 'failed' } });
    return 'failed' as const;
  }
  return transaction(async (session) => {
    const campaign = await BrandCampaign.findById(known._id).session(session);
    const attempt = campaign?.tries.find((entry) => entry.reference === reference);
    if (!campaign || !attempt) return null;
    if (attempt.status === 'paid' || attempt.status === 'problem') return attempt.status;
    const wrong = found.reference !== reference || found.currency !== 'GHS' || found.amount !== Math.round(campaign.price * 100) ? `Paystack reported ${found.amount / 100} ${found.currency}, the price is ${campaign.price} GHS`
      : campaign.payment ? 'it was already paid' : campaign.status === 'cancelled' ? 'it was cancelled' : '';
    attempt.status = wrong ? 'problem' : 'paid';
    campaign.set('hiddenAt', undefined); // money came after all, so a deleted campaign is back in the list
    if (!wrong) await markPaid(campaign, session, { method: 'paystack', reference, amount: campaign.price, receivedOn: now }, 'Paystack', now);
    await campaign.save({ session });
    await notifyAdmin('systemAlerts', wrong
      ? { title: 'Advert payment to check', message: `Money came for ${campaign.name} (reference ${reference}), but ${wrong}. Check it in the Paystack dashboard and refund it if needed.`.slice(0, 480), link: '/admin/marketplace/brands' }
      : { title: 'A brand has paid', message: `${campaign.name} is paid and shows by itself from ${moment(campaign.startsAt)}.`, link: '/admin/marketplace/brands' }, session);
    return attempt.status;
  });
}

/** One tap: the same advert again, right after this one. Gives the new advert's code, to be paid on the same page. */
export async function renewAdvert(body: unknown, now = new Date()) {
  const row = await read(codeOf(body)), again = await renewal(row, now);
  const already = async () => { const next = await BrandCampaign.findOne({ renews: sameId(row._id) }).select('_id').lean(); return next && { code: payCode(next._id) }; };
  const next = await already();
  if (next) return next;
  if (!again) throw new HttpError(409, "This advert can't be renewed here. Please send us a new request, or call us.");
  const { pack, startsAt } = again;
  try {
    return await transaction(async (session) => {
      const campaign = new BrandCampaign({
        brand: row.brand!._id, name: row.name, package: pack.key, packageName: pack.name, places: pack.places, category: '', price: pack.price,
        wideImage: row.wideImage, phoneImage: row.phoneImage, alt: row.alt, link: row.link, startsAt, endsAt: new Date(startsAt.getTime() + pack.days * DAY),
        status: 'approved', approvedBy: row.approvedBy, createdBy: 'The brand', renews: row._id, payBy: new Date(now.getTime() + PAY_DAYS * DAY), ...(row.contact && { contact: row.contact }),
        history: [{ action: 'renewed', actor: 'The brand', at: now, note: 'The same pictures and link, approved before' }],
      });
      await checkRoom(campaign, session, 'This place is already full after your advert ends. Please call us and we find other days.');
      await campaign.save({ session });
      await notifyAdmin('systemAlerts', { title: 'A brand renews its advert', message: `${campaign.name} goes on from ${moment(startsAt)} once it is paid.`, link: '/admin/marketplace/brands' }, session);
      await askToPay(campaign, session, 'Your advert goes on');
      return { code: payCode(campaign._id) };
    });
  } catch (error) {
    const made = (error as { code?: number }).code === 11000 ? await already() : null; // two taps at once
    if (made) return made;
    throw error;
  }
}

/** Tells brands once, three days before the end, how to carry on. Safe to run often and in several places at once. */
export async function remindBrands(now = new Date()) {
  if (!brandEmailsOn()) return 0;
  const rows = await BrandCampaign.find({ status: 'approved', payment: { $exists: true }, package: { $ne: '' }, remindedAt: { $exists: false }, startsAt: { $lte: now }, endsAt: { $gt: now, $lte: new Date(now.getTime() + REMIND) } })
    .populate('brand', 'name status').limit(50).lean<Row[]>();
  let sent = 0;
  for (const row of rows) {
    if (!(await renewal(row, now)) || await BrandCampaign.exists({ renews: sameId(row._id) })) continue;
    const claimed = await BrandCampaign.updateOne({ _id: row._id, remindedAt: { $exists: false } }, { $set: { remindedAt: now } });
    if (!claimed.modifiedCount) continue;
    await emailBrand(await contactOf({ contact: row.contact ?? null, brand: row.brand!._id }), {
      subject: 'Your GreenFarm advert ends soon', button: { label: 'Renew my advert', link: payLink(row._id) },
      lines: [`Your advert ends on ${moment(row.endsAt)}.`, 'To keep it on GreenFarm, renew it with one tap and pay. If you do nothing, it ends by itself and nothing is charged.'],
    });
    sent += 1;
  }
  return sent;
}
/** Sends the payment link again. After the time to pay it gives a new one, if the place is still free. */
export async function resendLink(campaign: BrandCampaignDocument, session: Parameters<typeof checkRoom>[1], now = new Date()) {
  if (campaign.payment) throw new HttpError(409, 'This advert is already paid');
  if (campaign.status !== 'approved') throw new HttpError(409, 'Only an approved advert can be paid');
  if (!campaign.payBy || campaign.payBy <= now) {
    await checkRoom(fromNow(campaign, now), session);
    campaign.payBy = new Date(now.getTime() + PAY_DAYS * DAY);
  }
  await askToPay(campaign, session!, 'Your advert is approved');
}
