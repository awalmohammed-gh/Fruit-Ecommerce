/**
 * Brand advertising (2026-12-22: BRAND_ADVERTISING.md). Views and clicks: services/brandCounts.ts. Module: marketing.
 * Outside businesses pay GreenFarm to show a picture advert. This keeps the records: enquiries, brands and campaigns
 * with their approval and payment, and gives the store the ones that run now (runningPictures).
 * Called by controllers/brandController.ts. Models: Brand, BrandCampaign, BrandEnquiry, PlatformOperation (audit log).
 *
 * Who does what (the routes check the permission; each step also needs the right status here):
 * - marketing (marketplace:manage): enquiries, brands, and preparing, submitting, pausing, resuming and cancelling;
 * - the Super Admin alone: approving a campaign or sending it back with a reason;
 * - finance (finance:write): confirming that the money arrived, and undoing a confirmation made by mistake.
 * So nobody but the Super Admin can put an advert live alone.
 *
 * Rules:
 * - A campaign runs only when it is approved, paid, inside its days and its brand is active (campaignState).
 * - Only a draft can be edited. Changing an approved one takes it back to draft, so new pictures and links are always
 *   approved again. The price can't change once it is paid.
 * - A place has room for a few adverts at a time (checkRoom), checked on submitting, approving and moving.
 * - A brand gets every day it pays for: money confirmed after the start makes the advert start then, once.
 * - The amount received must be exactly the agreed price, and one payment (method and number) pays for one campaign.
 * - Pictures must be uploaded here (checked and rebuilt by the upload service), never linked from another website; no
 *   HTML, scripts or tracking pictures are accepted anywhere. Links are store pages or https addresses.
 * - Every change is in the campaign's own history and in the audit log.
 * Times are Accra times, which is UTC all year. Prices, room and times: services/brandSettings.ts.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import Brand, { BRAND_LIMITS, BRAND_STATUSES, type BrandDocument } from '../models/Brand.js';
import BrandCampaign, {
  BRAND_CAMPAIGN_LIMITS as LIMITS, BRAND_PLACES, PAYMENT_METHODS, type BrandCampaignDocument, type BrandCampaignFields, type HISTORY_ACTIONS,
} from '../models/BrandCampaign.js';
import BrandEnquiry, { ENQUIRY_LIMITS, ENQUIRY_PLACES, ENQUIRY_STATUSES } from '../models/BrandEnquiry.js';
import Category from '../models/Category.js';
import { recordOperation } from '../models/PlatformOperation.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject, email, phone, platformPicture, text } from '../middleware/validate.js';
import { notifyAdmin } from './notifications.js';
import { transaction } from './orders.js';
import { totalsFor } from './brandCounts.js';
import { AHEAD_DAYS, brandSettings, checkRoom, DAY, LEAD_DAYS, priceFor, times } from './brandSettings.js';
import { discardUpload } from './uploadedFiles.js';

type Body = Record<string, unknown>;
type Admin = { _id: string; email: string };
type Action = typeof HISTORY_ACTIONS[number];
/** The newest of each list that staff see. */
const LISTED = 300;
/** Enquiries nobody has read yet: beyond this the form is closed for a while, so it can't be used to fill the database. */
export const MAX_NEW_ENQUIRIES = 300;

export type CampaignState = 'draft' | 'submitted' | 'awaiting-payment' | 'scheduled' | 'running' | 'paused' | 'brand-suspended' | 'ended' | 'cancelled';

/** Where a campaign is now. Only "running" may ever be shown to shoppers. */
export function campaignState(campaign: Pick<BrandCampaignFields, 'status' | 'startsAt' | 'endsAt'> & { payment?: unknown }, brandStatus: string, now = new Date()): CampaignState {
  if (campaign.status === 'cancelled' || campaign.status === 'draft') return campaign.status;
  if (campaign.endsAt <= now) return 'ended';
  if (campaign.status === 'submitted') return 'submitted';
  if (brandStatus !== 'active') return 'brand-suspended';
  if (campaign.status === 'paused') return 'paused';
  if (!campaign.payment) return 'awaiting-payment';
  return campaign.startsAt > now ? 'scheduled' : 'running';
}

/**
 * What shoppers get: the adverts that run at this moment, and only what the page draws. Never the price, the dates, the
 * staff or the brand's contact details. Oldest first, so the order (and with it the turns) is steady.
 */
export async function runningPictures(now = new Date()) {
  const rows = await BrandCampaign.find({ status: 'approved', payment: { $exists: true }, startsAt: { $lte: now }, endsAt: { $gt: now } })
    .sort({ startsAt: 1, _id: 1 }).select('status payment.method startsAt endsAt places category wideImage phoneImage alt link').populate('brand', 'name status').lean<WithBrand[]>();
  return rows.filter((row) => campaignState(row, row.brand?.status ?? 'suspended', now) === 'running')
    .map(({ _id, brand, places, category, wideImage, phoneImage, alt, link }) => ({ id: String(_id), brand: brand!.name, places, category, wideImage, phoneImage, alt, link }));
}

// ---------- Reading the request ----------

function webAddress(body: Body, key: string, label: string, max: number) {
  const value = text(body, key, { max });
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.')) return value;
  } catch { /* not an address */ }
  throw new HttpError(400, `${label} must be a full address that starts with https://`);
}
/** A page on this store ("/products") or an https address. */
function destination(body: Body) {
  const value = text(body, 'link', { max: LIMITS.link });
  if (value.startsWith('/') && !value.startsWith('//') && !/[\\\s]/.test(value)) return value;
  return webAddress(body, 'link', 'The link', LIMITS.link);
}
/** "2026-12-24" as that day's first moment. */
function day(body: Body, key: string, label: string) {
  const value = text(body, key, { max: 10 });
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00.000Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new HttpError(400, `Choose ${label}`);
  return date;
}
function amount(value: unknown, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > LIMITS.price || Math.round(value * 100) / 100 !== value)
    throw new HttpError(400, `${label} must be from GH₵1 to GH₵${LIMITS.price.toLocaleString('en-GH')}, with at most two decimal places`);
  return value;
}
function oneOf<T extends string>(value: unknown, choices: readonly T[], message: string): T {
  const found = choices.find((choice) => choice === value);
  if (!found) throw new HttpError(400, message);
  return found;
}
function placesOf(value: unknown) {
  if (!Array.isArray(value) || value.some((place) => !BRAND_PLACES.includes(place))) throw new HttpError(400, 'Choose where the advert goes');
  return BRAND_PLACES.filter((place) => value.includes(place));
}
function reasonOf(body: unknown, what: string) {
  bodyObject(body);
  const reason = text(body, 'reason', { max: LIMITS.note });
  if (reason.length < 5) throw new HttpError(400, `Say why ${what}, in 5 to ${LIMITS.note} characters`);
  return reason;
}
const byId = (id: string, missing: string) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw new HttpError(404, missing);
  return new mongoose.Types.ObjectId(id);
};

// ---------- Enquiries ----------

/**
 * Reads what a business sent (public), before its picture is even looked at. `fax` is a box people never see: only
 * programs fill it in, and then this gives null.
 * The price is worked out here. `price` in the request is only what the business saw (null: no price yet): if it has
 * changed since, the business is told and nothing is sent.
 */
export async function readEnquiry(body: unknown, now = new Date()) {
  bodyObject(body);
  if (typeof body.fax === 'string' && body.fax.trim()) return null;
  const place = oneOf(body.place, ENQUIRY_PLACES, 'Choose where you want it, or let us choose');
  const { startsAt, endsAt, days } = times(body);
  // An hour's grace for a form that was filled in slowly.
  if (startsAt.getTime() < now.getTime() + LEAD_DAYS * DAY - 3_600_000) throw new HttpError(400, `Choose a start at least ${LEAD_DAYS} days from now`);
  if (startsAt.getTime() > now.getTime() + (AHEAD_DAYS + 1) * DAY) throw new HttpError(400, `Choose a start within ${AHEAD_DAYS} days`);
  const price = place === 'unsure' ? null : priceFor((await brandSettings()).prices[place], days);
  if (price !== (body.price ?? null)) throw new HttpError(409, 'The price has just changed. Please check the new price and send it again.');
  const fields = {
    place, startsAt, endsAt, days, ...(price !== null && { price }),
    company: text(body, 'company', { required: true, max: BRAND_LIMITS.name }),
    contactName: text(body, 'contactName', { required: true, max: BRAND_LIMITS.contactName }),
    email: email(body), phone: phone(body, true),
    website: webAddress(body, 'website', 'Your website', BRAND_LIMITS.website),
    budget: place === 'unsure' ? text(body, 'budget', { required: true, max: ENQUIRY_LIMITS.budget }) : '',
    message: text(body, 'message', { required: true, max: ENQUIRY_LIMITS.message }),
  };
  if (await BrandEnquiry.countDocuments({ status: 'new' }).limit(MAX_NEW_ENQUIRIES) >= MAX_NEW_ENQUIRIES)
    throw new HttpError(503, "We can't take more requests right now. Please call or email us instead.");
  return fields;
}

/** Keeps a checked request, with its stored picture if it has one. Nothing is shown or approved: staff are only told. */
export async function keepEnquiry(checked: NonNullable<Awaited<ReturnType<typeof readEnquiry>>>, picture?: { url?: string | undefined; publicId: string }) {
  const fields = { ...checked, picture: picture?.url ?? '', pictureId: picture?.publicId ?? '' };
  await transaction(async (session) => {
    await BrandEnquiry.create([fields], { session });
    await notifyAdmin('systemAlerts', { title: 'A brand wants to advertise', message: `${fields.company} asked about advertising on GreenFarm.`, link: '/admin/marketplace/brands?tab=enquiries' }, session);
  });
}

export const enquiries = () => BrandEnquiry.find().sort({ createdAt: -1 }).limit(LISTED).select('-__v -pictureId').lean();

/** Closing a request deletes its picture, unless a campaign uses it. */
export async function setEnquiryStatus(id: string, body: unknown, admin: Admin) {
  bodyObject(body);
  const status = oneOf(body.status, ENQUIRY_STATUSES, 'Choose new, contacted or closed');
  const enquiry = await BrandEnquiry.findById(byId(id, 'Request not found'));
  if (!enquiry) throw new HttpError(404, 'Request not found');
  const { picture, pictureId } = enquiry;
  const unwanted = status === 'closed' && !!pictureId && !(await BrandCampaign.exists({ $or: [{ wideImage: picture }, { phoneImage: picture }] }));
  enquiry.set({ status, handledBy: admin.email, ...(unwanted && { picture: '', pictureId: '' }) });
  await enquiry.save();
  if (unwanted) await discardUpload(pictureId, 'public');
  await recordOperation(admin, 'brand-enquiry-updated', { kind: 'brand', id, label: enquiry.company }, status);
  const { __v, pictureId: storageId, ...fields } = enquiry.toObject() as unknown as Record<string, unknown>; void __v; void storageId;
  return fields;
}

// ---------- Brands ----------

const nameKey = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();
function brandFields(body: unknown) {
  bodyObject(body);
  const name = text(body, 'name', { required: true, max: BRAND_LIMITS.name });
  return {
    name, key: nameKey(name), contactName: text(body, 'contactName', { required: true, max: BRAND_LIMITS.contactName }),
    email: email(body), phone: phone(body, true), website: webAddress(body, 'website', 'The website', BRAND_LIMITS.website),
    business: text(body, 'business', { max: BRAND_LIMITS.business }), notes: text(body, 'notes', { max: BRAND_LIMITS.notes }),
  };
}
const plainBrand = (brand: BrandDocument) => { const { key, __v, ...rest } = brand.toObject() as unknown as Record<string, unknown>; void key; void __v; return rest; };
const nameTaken = (error: unknown): never => {
  if ((error as { code?: number }).code === 11000) throw new HttpError(409, 'A brand with this name is already there');
  throw error;
};

export const brands = () => Brand.find().sort({ createdAt: -1 }).limit(LISTED).select('-key -__v').lean();

export async function createBrand(body: unknown, admin: Admin) {
  const brand = await Brand.create({ ...brandFields(body), createdBy: admin.email }).catch(nameTaken) as BrandDocument;
  await recordOperation(admin, 'brand-saved', { kind: 'brand', id: String(brand._id), label: brand.name }, 'added');
  return plainBrand(brand);
}
export async function updateBrand(id: string, body: unknown, admin: Admin) {
  const fields = brandFields(body);
  const brand = await Brand.findById(byId(id, 'Brand not found'));
  if (!brand) throw new HttpError(404, 'Brand not found');
  brand.set(fields);
  await brand.save().catch(nameTaken);
  await recordOperation(admin, 'brand-saved', { kind: 'brand', id, label: brand.name });
  return plainBrand(brand);
}
/** Suspending stops every advert of the brand at once; making it active again lets the ones still in their days go on. */
export async function setBrandStatus(id: string, body: unknown, admin: Admin) {
  bodyObject(body);
  const status = oneOf(body.status, BRAND_STATUSES, 'Choose active or suspended');
  const brand = await Brand.findById(byId(id, 'Brand not found'));
  if (!brand) throw new HttpError(404, 'Brand not found');
  brand.status = status;
  await brand.save();
  await recordOperation(admin, 'brand-status-changed', { kind: 'brand', id, label: brand.name }, status);
  return plainBrand(brand);
}

// ---------- Campaigns ----------

type WithBrand = Omit<BrandCampaignFields, 'brand'> & { _id: Types.ObjectId; brand: { _id: Types.ObjectId; name: string; status: string } | null };
function shown(campaign: WithBrand, now: Date) {
  const { brand, ...rest } = campaign;
  return { ...rest, brand: { _id: brand?._id ?? null, name: brand?.name ?? 'Unknown brand' }, state: campaignState(campaign, brand?.status ?? 'suspended', now) };
}
export async function campaigns(now = new Date()) {
  const rows = await BrandCampaign.find().sort({ createdAt: -1 }).limit(LISTED).select('-__v').populate('brand', 'name status').lean<WithBrand[]>();
  const totals = await totalsFor(rows.map((row) => row._id));
  return rows.map((row) => ({ ...shown(row, now), ...(totals.get(String(row._id)) ?? { views: 0, clicks: 0 }) }));
}
async function oneCampaign(id: unknown) {
  const row = await BrandCampaign.findById(id).select('-__v').populate('brand', 'name status').lean<WithBrand>();
  return shown(row!, new Date());
}

/** The form's fields. Pictures, the words and the link may still be missing in a draft; submitting asks for them. */
async function campaignFields(body: unknown) {
  bodyObject(body);
  const places = placesOf(body.places);
  if (!places.length) throw new HttpError(400, 'Choose where the advert goes');
  const category = places.includes('category') ? text(body, 'category', { max: 60 }).toLowerCase() : '';
  if (category && !(await Category.exists({ slug: category }))) throw new HttpError(400, 'Choose a category from the list');
  const { startsAt, endsAt } = times(body);
  return {
    name: text(body, 'name', { required: true, max: LIMITS.name }), places, category, startsAt, endsAt,
    wideImage: platformPicture(body, 'wideImage', 'The wide picture'), phoneImage: platformPicture(body, 'phoneImage', 'The phone picture'),
    alt: text(body, 'alt', { max: LIMITS.alt }), link: destination(body), price: amount(body.price, 'The price'),
  };
}
function remember(campaign: BrandCampaignDocument, action: Action, admin: Admin, note = '') {
  campaign.history.push({ action, actor: admin.email, at: new Date(), ...(note && { note }) });
  if (campaign.history.length > LIMITS.history) campaign.set('history', campaign.history.slice(-LIMITS.history));
}
async function activeBrand(id: unknown, session?: ClientSession) {
  const brand = mongoose.isObjectIdOrHexString(id) ? await Brand.findById(id).session(session ?? null) : null;
  if (!brand) throw new HttpError(400, 'Choose the brand');
  if (brand.status !== 'active') throw new HttpError(409, `${brand.name} is suspended. Make it active again first.`);
  return brand;
}

export async function createCampaign(body: unknown, admin: Admin) {
  const fields = await campaignFields(body);
  const brand = await activeBrand((body as Body).brand);
  const campaign = new BrandCampaign({ ...fields, brand: brand._id, createdBy: admin.email });
  remember(campaign, 'created', admin);
  await campaign.save();
  await recordOperation(admin, 'brand-campaign-saved', { kind: 'brand-campaign', id: String(campaign._id), label: `${brand.name}: ${campaign.name}` }, 'added');
  return oneCampaign(campaign._id);
}

/**
 * Changes one campaign inside a transaction, with its audit record. `work` checks the status and makes the change; it
 * returns the audit log's word for the new state. Two people at once: the second is told to refresh (VersionError).
 */
async function change(id: string, admin: Admin, operation: 'brand-campaign-saved' | 'brand-campaign-status' | 'brand-payment-confirmed' | 'brand-payment-undone',
  work: (campaign: BrandCampaignDocument, session: ClientSession) => Promise<string | undefined> | string | undefined, reason?: string) {
  const key = byId(id, 'Campaign not found');
  await transaction(async (session) => {
    const campaign = await BrandCampaign.findById(key).session(session);
    if (!campaign) throw new HttpError(404, 'Campaign not found');
    const word = await work(campaign, session);
    await campaign.save({ session });
    const brand = await Brand.findById(campaign.brand).select('name').session(session).lean();
    await recordOperation(admin, operation, { kind: 'brand-campaign', id, label: `${brand?.name ?? 'Brand'}: ${campaign.name}` }, word, session, reason);
  });
  return oneCampaign(key);
}
const mustBe = (campaign: BrandCampaignDocument, statuses: string[], message: string) => {
  if (!statuses.includes(campaign.status)) throw new HttpError(409, message);
};

export async function updateCampaign(id: string, body: unknown, admin: Admin) {
  const fields = await campaignFields(body);
  return change(id, admin, 'brand-campaign-saved', async (campaign, session) => {
    mustBe(campaign, ['draft'], 'Only a draft can be edited. Take it back to draft first.');
    if (campaign.payment && fields.price !== campaign.price) throw new HttpError(409, "The price can't change: it is already paid");
    const brand = await activeBrand((body as Body).brand, session);
    if (campaign.payment && String(brand._id) !== String(campaign.brand)) throw new HttpError(409, "The brand can't change: it already paid for this campaign");
    campaign.set({ ...fields, brand: brand._id });
    remember(campaign, 'edited', admin);
    return undefined;
  });
}

/** Sends a finished draft to the Super Admin. */
export const submitCampaign = (id: string, admin: Admin, now = new Date()) => change(id, admin, 'brand-campaign-status', async (campaign, session) => {
  mustBe(campaign, ['draft'], 'Only a draft can be sent for approval');
  await activeBrand(campaign.brand, session);
  const missing = [[campaign.wideImage, 'the wide picture'], [campaign.phoneImage, 'the phone picture'], [campaign.alt, 'the words for the picture'], [campaign.link, 'the link']]
    .filter(([value]) => !value).map(([, label]) => label);
  if (missing.length) throw new HttpError(400, `Add ${missing.join(', ')} first`);
  if (campaign.endsAt <= now) throw new HttpError(400, 'Its time is over. Change the start first.');
  await checkRoom(campaign, session);
  campaign.status = 'submitted';
  remember(campaign, 'submitted', admin);
  await notifyAdmin('systemAlerts', { title: 'An advert needs your approval', message: `${campaign.name} is ready for you to check.`, link: '/admin/marketplace/brands?show=submitted' }, session);
  return 'waiting for approval';
});

/** The Super Admin's yes (the route lets nobody else in). */
export const approveCampaign = (id: string, admin: Admin, now = new Date()) => change(id, admin, 'brand-campaign-status', async (campaign, session) => {
  mustBe(campaign, ['submitted'], "This campaign isn't waiting for approval");
  await activeBrand(campaign.brand, session);
  if (campaign.endsAt <= now) throw new HttpError(409, 'Its time is over. Send it back so the start can be changed.');
  await checkRoom(campaign, session);
  campaign.set({ status: 'approved', approvedBy: admin.email });
  remember(campaign, 'approved', admin);
  return 'approved';
});

export async function sendBackCampaign(id: string, body: unknown, admin: Admin) {
  const reason = reasonOf(body, 'it is sent back');
  return change(id, admin, 'brand-campaign-status', (campaign) => {
    mustBe(campaign, ['submitted'], "This campaign isn't waiting for approval");
    campaign.status = 'draft';
    remember(campaign, 'sent-back', admin, reason);
    return 'sent back';
  }, reason);
}

/** Back to draft, to change something. It stops at once and needs approval again; a payment stays recorded. */
export const reopenCampaign = (id: string, admin: Admin) => change(id, admin, 'brand-campaign-status', (campaign) => {
  mustBe(campaign, ['submitted', 'approved', 'paused'], "This campaign can't be taken back to draft");
  campaign.set({ status: 'draft', approvedBy: '' });
  remember(campaign, 'reopened', admin);
  return 'draft';
});
export const pauseCampaign = (id: string, admin: Admin) => change(id, admin, 'brand-campaign-status', (campaign) => {
  mustBe(campaign, ['approved'], 'Only an approved campaign can be paused');
  campaign.status = 'paused';
  remember(campaign, 'paused', admin);
  return 'paused';
});
export const resumeCampaign = (id: string, admin: Admin) => change(id, admin, 'brand-campaign-status', (campaign) => {
  mustBe(campaign, ['paused'], "This campaign isn't paused");
  campaign.status = 'approved';
  remember(campaign, 'resumed', admin);
  return 'approved';
});
/**
 * Another start for an approved advert that hasn't run yet, e.g. because the money comes late. The number of days, the
 * picture and the price stay, so it isn't approved again.
 */
export async function moveCampaign(id: string, body: unknown, admin: Admin, now = new Date()) {
  bodyObject(body);
  const { startsAt } = times({ start: body.start, days: 1 });
  if (startsAt <= now) throw new HttpError(400, 'Choose a start in the future');
  return change(id, admin, 'brand-campaign-status', async (campaign, session) => {
    mustBe(campaign, ['approved', 'paused'], 'Only an approved campaign can be moved. Edit a draft instead.');
    if (campaign.payment && campaign.startsAt <= now) throw new HttpError(409, "It has already started, so it can't be moved");
    campaign.set({ startsAt, endsAt: new Date(startsAt.getTime() + campaign.endsAt.getTime() - campaign.startsAt.getTime()) });
    await checkRoom(campaign, session);
    remember(campaign, 'moved', admin, `Starts ${startsAt.toISOString().slice(0, 16).replace('T', ' ')}`);
    return 'moved';
  });
}
/** For good. Money already received stays recorded: giving any back is decided and done by people. */
export async function cancelCampaign(id: string, body: unknown, admin: Admin) {
  const reason = reasonOf(body, 'it is cancelled');
  return change(id, admin, 'brand-campaign-status', (campaign) => {
    if (campaign.status === 'cancelled') throw new HttpError(409, 'This campaign is already cancelled');
    campaign.status = 'cancelled';
    remember(campaign, 'cancelled', admin, reason);
    return 'cancelled';
  }, reason);
}

// ---------- Payments (finance) ----------

/** What Finance needs, and nothing more: approved campaigns to be paid, and every one already paid. */
export async function brandPayments(now = new Date()) {
  const rows = await BrandCampaign.find({ $or: [{ status: { $in: ['approved', 'paused'] } }, { payment: { $exists: true } }] })
    .sort({ createdAt: -1 }).limit(LISTED).select('brand name price startsAt endsAt status payment').populate('brand', 'name status').lean<WithBrand[]>();
  return rows.map((row) => shown(row, now));
}

/** Finance has seen the money: exactly the agreed price, with the bank's or network's own number. */
export async function confirmPayment(id: string, body: unknown, admin: Admin, now = new Date()) {
  bodyObject(body);
  const method = oneOf(body.method, PAYMENT_METHODS, 'Choose how the money came');
  const reference = text(body, 'reference', { required: true, max: LIMITS.reference }).toUpperCase().replace(/\s+/g, ' ');
  if (reference.length < 3) throw new HttpError(400, 'Enter the payment’s own number, at least 3 characters');
  const paid = amount(body.amount, 'The amount');
  const receivedOn = day(body, 'receivedOn', 'the day the money arrived');
  if (receivedOn > now) throw new HttpError(400, "The day the money arrived can't be in the future");
  if (await BrandCampaign.exists({ _id: { $ne: byId(id, 'Campaign not found') }, 'payment.method': method, 'payment.reference': reference }))
    throw new HttpError(409, 'This payment number is already used for another campaign');
  return change(id, admin, 'brand-payment-confirmed', async (campaign, session) => {
    if (campaign.payment) throw new HttpError(409, 'This campaign is already paid');
    mustBe(campaign, ['approved', 'paused'], 'Only an approved campaign can be paid');
    if (paid !== campaign.price) throw new HttpError(400, `The agreed price is GH₵${campaign.price.toFixed(2)}. Record the payment only when exactly that amount has arrived.`);
    campaign.set('payment', { method, reference, amount: paid, receivedOn, confirmedBy: admin.email, confirmedAt: now });
    // Late money: it starts now and keeps all its days. Only the first time, so confirming again after a mistake adds none.
    if (campaign.startsAt < now && !campaign.history.some((event) => event.action === 'payment-confirmed')) {
      campaign.set({ startsAt: now, endsAt: new Date(now.getTime() + campaign.endsAt.getTime() - campaign.startsAt.getTime()) });
      await checkRoom(campaign, session, 'Its start has passed and its place is full now. Ask marketing to move the start first, then confirm the money.');
      remember(campaign, 'moved', admin, 'The money came after the start, so it starts now');
    }
    remember(campaign, 'payment-confirmed', admin, `${method} ${reference}`);
    return 'paid';
  });
}

/** A confirmation made by mistake: the advert stops until it is paid again. Not a refund. */
export async function undoPayment(id: string, body: unknown, admin: Admin) {
  const reason = reasonOf(body, 'the confirmation is undone');
  return change(id, admin, 'brand-payment-undone', (campaign) => {
    if (!campaign.payment) throw new HttpError(409, "This campaign isn't paid");
    remember(campaign, 'payment-undone', admin, `${campaign.payment.method} ${campaign.payment.reference}: ${reason}`.slice(0, LIMITS.note));
    campaign.set('payment', undefined);
    return 'not paid';
  }, reason);
}

// ---------- Sidebar counts (services/navBadges.ts) ----------

const notOver = (now: Date) => ({ endsAt: { $gt: now } });
/** Enquiries nobody has read, and campaigns waiting for the Super Admin. */
export async function brandWork(superAdmin: boolean, now = new Date()) {
  const [enquiriesNew, toApprove] = await Promise.all([
    BrandEnquiry.countDocuments({ status: 'new' }), superAdmin ? BrandCampaign.countDocuments({ status: 'submitted', ...notOver(now) }) : 0,
  ]);
  return { enquiries: enquiriesNew, toApprove };
}
/** Approved campaigns whose money Finance has still to confirm. */
export const brandPaymentsWaiting = (now = new Date()) =>
  BrandCampaign.countDocuments({ status: { $in: ['approved', 'paused'] }, payment: { $exists: false }, ...notOver(now) });
