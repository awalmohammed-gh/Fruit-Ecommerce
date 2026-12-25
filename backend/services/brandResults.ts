/**
 * A brand's private results page (2026-12-25): how its advert is doing, without an account. Module: brand advertising
 * (BRAND_ADVERTISING.md). Called by controllers/brandController.ts and the servers' 15-minute sweep.
 * - resultsView: what the page shows. The code from the link (services/brandEmails.ts) is the only key;
 * - sendResultsLink / replaceResultsLink: for staff, to email the link again, or to cancel it and make a new one;
 * - mailResults: tells each brand once that its advert is live, and once how it went when it has ended.
 *
 * The page only reads. It never gets the price, contact details, staff, the history, other adverts or anything about
 * shoppers. The numbers are daily totals and a guide, not proof (services/brandCounts.ts), and the page says so.
 */
import type { Types } from 'mongoose';
import BrandCampaign, { type BrandCampaignFields } from '../models/BrandCampaign.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject } from '../middleware/validate.js';
import { campaignState, changeCampaign, contactOf, moment, remember, type Admin, type CampaignState } from './brandAdverts.js';
import { campaignResults, totalsFor } from './brandCounts.js';
import { brandEmailsOn, emailBrand, idInCode, isResultsCode, requestPage, resultsLink } from './brandEmails.js';
import { DAY } from './brandSettings.js';

type Row = Omit<BrandCampaignFields, 'brand'> & { _id: Types.ObjectId; brand: { _id: Types.ObjectId; name: string; status: string } | null };
const GONE = "This link isn't right, or a newer one has replaced it. Open the link in our latest email, or call us.";
/** Views still arrive for a few minutes after the end, so the last email waits for them. */
const SETTLE = 10 * 60_000;
/** An advert that ended longer ago than this gets no email about it any more. */
const LATEST = 7 * DAY;
/** Campaigns saved before this page existed have no number yet. */
const numberOf = (campaign: { resultsNumber?: number | null | undefined }) => campaign.resultsNumber ?? 1;

/** What a brand needs to know of the office's many states. */
const PUBLIC_STATE: Record<CampaignState, 'waiting' | 'running' | 'paused' | 'ended' | 'cancelled'> = {
  'awaiting-payment': 'waiting', unpaid: 'waiting', scheduled: 'waiting', running: 'running',
  draft: 'paused', submitted: 'paused', paused: 'paused', 'brand-suspended': 'paused', ended: 'ended', cancelled: 'cancelled',
};

export async function resultsView(body: unknown, now = new Date()) {
  bodyObject(body);
  const id = idInCode(body.code);
  const row = id && await BrandCampaign.findOne({ _id: id, hiddenAt: { $exists: false } })
    .select('resultsNumber packageName places wideImage phoneImage alt startsAt endsAt status payment.method payBy').populate('brand', 'name status').lean<Row>();
  // The same answer for a wrong key, a replaced link and an advert that isn't there.
  if (!row || !isResultsCode(body.code, id, numberOf(row))) throw new HttpError(404, GONE);
  return {
    brand: row.brand?.name ?? '', packageName: row.packageName, places: row.places, wideImage: row.wideImage, phoneImage: row.phoneImage, alt: row.alt,
    startsAt: row.startsAt, endsAt: row.endsAt, state: PUBLIC_STATE[campaignState(row, row.brand?.status ?? 'suspended', now)], asOf: now,
    results: await campaignResults(id),
  };
}

// ---------- Staff ----------

/** Only a paid advert has a results page: nothing else ever runs. */
const mustBePaid = (campaign: { payment?: unknown }) => { if (!campaign.payment) throw new HttpError(409, 'Only a paid advert has a results page'); };

/** Emails the link again. @returns the link, to send another way too, and the address it is going to. */
export async function sendResultsLink(id: string, admin: Admin) {
  let link: string | null = null, to = { name: '', email: '' };
  await changeCampaign(id, admin, 'brand-campaign-status', async (campaign, session) => {
    mustBePaid(campaign);
    [link, to] = [resultsLink(campaign._id, numberOf(campaign)), await contactOf(campaign, session)];
    remember(campaign, 'results-sent', admin);
    return 'results link sent';
  });
  void emailBrand(to, {
    subject: 'See how your GreenFarm advert is doing', button: { label: 'See the results', link },
    lines: ['Here is your private results page. Open it any time: it always shows the latest numbers.', ONLY_YOU],
  });
  return { link, to: to.email, emailed: brandEmailsOn() };
}
/** The old link stops working at once. The new one isn't emailed by itself: the address may be the wrong person's. */
export async function replaceResultsLink(id: string, admin: Admin) {
  let link: string | null = null, to = '';
  await changeCampaign(id, admin, 'brand-campaign-status', async (campaign, session) => {
    mustBePaid(campaign);
    campaign.resultsNumber = numberOf(campaign) + 1;
    [link, to] = [resultsLink(campaign._id, campaign.resultsNumber), (await contactOf(campaign, session)).email];
    remember(campaign, 'results-replaced', admin);
    return 'results link replaced';
  });
  return { link, to, emailed: false };
}

// ---------- Emails sent by themselves ----------

const ONLY_YOU = 'This link is only for you. Anyone who has it can see these numbers, but nobody can change or pay anything there.';
const times = (count: number) => `${count.toLocaleString('en-GH')} time${count === 1 ? '' : 's'}`;

/** Marks the email as sent before sending it, so two servers at the same moment send one. */
const claim = async (id: Types.ObjectId, mark: 'liveMailAt' | 'endMailAt', now: Date) =>
  (await BrandCampaign.updateOne({ _id: id, [mark]: { $exists: false } }, { $set: { [mark]: now } })).modifiedCount === 1;
const toMail = (filter: Record<string, unknown>) =>
  BrandCampaign.find({ payment: { $exists: true }, hiddenAt: { $exists: false }, ...filter }).populate('brand', 'name status').limit(50).lean<Row[]>();
const contact = (row: Row) => contactOf({ contact: row.contact ?? null, brand: row.brand!._id });

/** "Your advert is live" and "Your advert has ended", each once. Safe to run often and in several places at once. */
export async function mailResults(now = new Date()) {
  if (!brandEmailsOn()) return 0;
  let sent = 0;
  for (const row of await toMail({ status: 'approved', startsAt: { $lte: now }, endsAt: { $gt: now }, liveMailAt: { $exists: false } })) {
    if (campaignState(row, row.brand?.status ?? 'suspended', now) !== 'running' || !await claim(row._id, 'liveMailAt', now)) continue;
    await emailBrand(await contact(row), {
      subject: 'Your advert is live on GreenFarm', button: { label: 'See how it is doing', link: resultsLink(row._id, numberOf(row)) },
      lines: [`Shoppers see it until ${moment(row.endsAt)}, Ghana time.`, 'On your private results page you see how often it is seen and opened, day by day. Open it any time: it always shows the latest numbers.', ONLY_YOU],
    });
    sent += 1;
  }
  const over = await toMail({ status: { $in: ['approved', 'paused'] }, endsAt: { $lte: new Date(now.getTime() - SETTLE), $gt: new Date(now.getTime() - LATEST) }, endMailAt: { $exists: false } });
  const totals = await totalsFor(over.map((row) => row._id));
  for (const row of over) {
    if (row.brand?.status !== 'active' || !await claim(row._id, 'endMailAt', now)) continue;
    const { views, clicks } = totals.get(String(row._id)) ?? { views: 0, clicks: 0 };
    await emailBrand(await contact(row), {
      subject: 'Your GreenFarm advert has ended: the results', button: { label: 'See all the results', link: resultsLink(row._id, numberOf(row)) }, second: { label: 'Advertise again', link: requestPage() },
      lines: [
        `It ran from ${moment(row.startsAt)} to ${moment(row.endsAt)}, Ghana time. Thank you for advertising with us.`,
        `It was seen ${times(views)} and opened ${times(clicks)}.`,
        'These numbers are a good guide, not an exact count: one person can be counted more than once.',
      ],
    });
    sent += 1;
  }
  return sent;
}
