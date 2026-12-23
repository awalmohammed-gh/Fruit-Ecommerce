/**
 * Tells a seller's team that a boost is about to end, and that it has ended (2026-12-23). Module: promotions
 * (BOOSTS_V2.md, step 4). Run by the servers' 15-minute sweep (server.ts and serverless.ts), next to remindBrands.
 *
 * - One day before the end, once (`remindedAt`). Not for one-day boosts: they have only just started.
 * - When the days are over, once (`endNoticeAt`). Boosts that ended more than LATE ago are left alone, so nobody is
 *   told about old ones.
 * Never about a boost GreenFarm stopped (that has its own notice), or one deleted or taken off the seller's list.
 * Both are Seller Center notices (and web push, for those who turned it on) for members who may see the products.
 * Nothing is charged or renewed: the notice only opens the Boosts page, at the history with Boost Again.
 * The mark and the notice are saved in one transaction, so several servers running this at once send it once, and one
 * that fails is tried again by the next sweep.
 */
import type { QueryFilter, Types } from 'mongoose';
import { boostSettings, closeEnded, MODELS, type AdvertFields, type AdvertKind } from './boosts.js';
import { notifyVendor } from './notifications.js';
import { transaction } from './orders.js';
import { safeMessage } from './securityLog.js';

const DAY = 24 * 60 * 60 * 1000;
/** A boost that ended longer ago than this gets no notice (no visitor woke the server, or it is from before this). */
const LATE = 3 * DAY;
/** At most this many of each kind in one sweep; the next one goes on with the rest. */
const BATCH = 100;
const moment = (date: Date) => date.toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' });

type Row = Pick<AdvertFields, 'vendorId' | 'productName' | 'storeName' | 'package' | 'endsAt'> & { _id: Types.ObjectId };
type Mark = 'remindedAt' | 'endNoticeAt';

/** What the seller reads. `selling`: GreenFarm sells boosts now, so buying another one can be suggested. */
function text(row: Row, mark: Mark, selling: boolean) {
  const what = row.storeName ? 'Your Official Store boost' : `The boost of ${row.productName}`;
  const { days } = row.package, when = moment(row.endsAt!);
  return mark === 'remindedAt'
    ? { title: 'Boost ends soon', message: `${what} ends on ${when}. Nothing is renewed or charged by itself.${selling ? ' You can boost again when it is over.' : ''}` }
    : { title: 'Boost ended', message: `${what} ended on ${when}, after ${days} ${days === 1 ? 'day' : 'days'}.${selling ? " To carry on, choose Boost Again: a new payment at today's price." : ''}` };
}

/** Sends what is due. Safe to run often and in several places at once. Returns how many notices were sent. */
export async function remindBoosts(now = new Date()) {
  const kinds: AdvertKind[] = ['product', 'store'];
  await Promise.all(kinds.map((kind) => closeEnded(kind, {}, now)));
  const shown = { hiddenAt: { $exists: false }, sellerHidden: { $ne: true } };
  const due: [Mark, QueryFilter<AdvertFields>][] = [
    ['remindedAt', { ...shown, status: 'active', endsAt: { $gt: now, $lte: new Date(now.getTime() + DAY) }, 'package.days': { $gt: 1 }, remindedAt: { $exists: false } }],
    ['endNoticeAt', { ...shown, status: 'ended', endsAt: { $gt: new Date(now.getTime() - LATE), $lte: now }, endNoticeAt: { $exists: false } }],
  ];
  let selling: boolean | undefined, sent = 0;
  for (const kind of kinds) for (const [mark, filter] of due) {
    const rows = await MODELS[kind].find(filter).select('vendorId productName storeName package endsAt').limit(BATCH).lean<Row[]>();
    for (const row of rows) {
      selling ??= (await boostSettings()).enabled;
      const notice = text(row, mark, selling);
      try {
        // Checked again as it is marked: it may just have been stopped, or told about by another server.
        sent += await transaction(async (session) => {
          const { modifiedCount } = await MODELS[kind].updateOne({ ...filter, _id: row._id }, { $set: { [mark]: now } }, { session });
          if (modifiedCount) await notifyVendor(row.vendorId, { ...notice, type: 'vendor-promotion', permission: 'catalog:read', page: mark === 'endNoticeAt' ? 'boosts#boost-history' : 'boosts' }, session);
          return modifiedCount;
        });
      } catch (error) {
        console.error('A boost reminder could not be sent:', safeMessage(error)); // the others still go out
      }
    }
  }
  return sent;
}
