/**
 * The promotional flyer for boosts on sellers' Home pages. Module: promotions. Kept in the boost settings
 * (models/BoostSettings.ts, "flyer"); used by services/boosts.ts (the seller's summary) and controllers/boostController.ts.
 * - The Super Admin changes it (PUT /api/admin/marketplace/boosts/flyer): on or off, words, picture, both buttons.
 * - Sellers get only what is needed to draw it, and only when it is on, the member is the owner (only the owner can
 *   pay), the business is selling, and at least one thing it offers can really be bought now.
 * Security: the words are plain text without < or >, and are drawn as text. The picture is GreenFarm's own one, none, or
 * one uploaded to the flyer's own folder, which passed the upload checks; never an address from the request alone.
 * The buttons have no address here: they always open the seller's own Boosts page.
 */
import type { Types } from 'mongoose';
import BoostSettings, { FLYER_LIMITS, type BoostSettingsFields } from '../models/BoostSettings.js';
import UploadedFile from '../models/UploadedFile.js';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject } from '../middleware/validate.js';

type Kind = 'product' | 'store';
const KINDS: readonly Kind[] = ['product', 'store'];
export interface Flyer {
  enabled: boolean; headline: string; description: string; image: string; wide: boolean;
  product: { enabled: boolean; label: string }; store: { enabled: boolean; label: string };
  version: number; updatedAt?: Date; updatedBy?: string;
}

export const FLYER_FOLDER = 'greenfarm/flyer';
const DEFAULT_PICTURE = '/content/boost-flyer.jpg';
const START: Flyer = {
  enabled: true,
  headline: 'Get More Visibility for Your Products and Store',
  description: 'Promote your best products or your entire store with GreenFarm Boosts and reach more shoppers, more clicks, and more sales.',
  image: DEFAULT_PICTURE, wide: true,
  product: { enabled: true, label: 'Boost a Product' }, store: { enabled: true, label: 'Boost My Store' },
  version: 1,
};
const VIEW_LABELS: Record<Kind, string> = { product: 'View My Product Boosts', store: 'View My Store Boost' };
const MIN_PICTURE = { width: 600, height: 300 };
/** A picture at least this many times as wide as high fills the whole flyer; others stand beside the words. */
const WIDE_FROM = 2.2;

/** The flyer as saved, or the starting one. */
export const flyerOf = (saved: BoostSettingsFields['flyer'] | undefined): Flyer => (saved ? saved as Flyer : START);

function words(body: Record<string, unknown>, key: string, name: string, max: number) {
  const value = typeof body[key] === 'string' ? body[key].replace(/\s+/g, ' ').trim() : '';
  if (!value) throw new HttpError(400, `${name} can't be empty`);
  if (value.length > max) throw new HttpError(400, `${name} can have at most ${max} characters`);
  if (/[<>]/.test(value)) throw new HttpError(400, `${name}: use plain words, without < or >`);
  return value;
}
function button(body: unknown, name: string) {
  bodyObject(body);
  if (typeof body.enabled !== 'boolean') throw new HttpError(400, `Choose whether ${name.toLowerCase()} is on or off`);
  return { enabled: body.enabled, label: words(body, 'label', name, FLYER_LIMITS.label) };
}

/** The chosen picture and whether it is banner-shaped, measured by the server when it was stored. */
async function picture(value: unknown, now: Flyer) {
  if (value === '') return { image: '', wide: true };
  if (value === DEFAULT_PICTURE) return { image: DEFAULT_PICTURE, wide: true };
  if (value === now.image) return { image: now.image, wide: now.wide };
  const file = typeof value === 'string'
    ? await UploadedFile.findOne({ 'owner.kind': 'admin', status: 'approved', url: value }).select('publicId width height').lean() : null;
  if (!file?.publicId.startsWith(`${FLYER_FOLDER}/`) || !file.width || !file.height) throw new HttpError(400, 'Upload the picture here first, then save');
  if (file.width < MIN_PICTURE.width || file.height < MIN_PICTURE.height) throw new HttpError(400, `This picture is too small to look sharp. Use one of at least ${MIN_PICTURE.width} × ${MIN_PICTURE.height} pixels.`);
  return { image: value as string, wide: file.width / file.height >= WIDE_FROM };
}

/**
 * Saves and publishes the flyer. body: enabled, headline, description, image, product and store ({ enabled, label }), and
 * seenUpdatedAt: the updatedAt of the flyer the page showed (null: never saved). Saved again since: nothing changes (409).
 * The version grows only when what sellers see changes, so switching it off and on doesn't bring it back to those who closed it.
 */
export async function saveFlyer(body: unknown, by: string): Promise<Flyer> {
  bodyObject(body);
  const { enabled, seenUpdatedAt } = body;
  if (typeof enabled !== 'boolean') throw new HttpError(400, 'Choose whether the flyer is on or off');
  if (seenUpdatedAt !== null && (typeof seenUpdatedAt !== 'string' || Number.isNaN(Date.parse(seenUpdatedAt)))) throw new HttpError(400, 'Refresh the page and try again');
  const now = flyerOf((await BoostSettings.findById('boost').select('flyer').lean())?.flyer);
  const content = {
    headline: words(body, 'headline', 'The headline', FLYER_LIMITS.headline),
    description: words(body, 'description', 'The description', FLYER_LIMITS.description),
    ...(await picture(body.image, now)),
    product: button(body.product, 'The first button'), store: button(body.store, 'The second button'),
  };
  if (!KINDS.some((kind) => content[kind].enabled)) throw new HttpError(400, 'Keep at least one button on');
  const changed = content.headline !== now.headline || content.description !== now.description || content.image !== now.image
    || KINDS.some((kind) => content[kind].enabled !== now[kind].enabled || content[kind].label !== now[kind].label);
  const flyer: Flyer = { ...content, enabled, version: now.version + (changed ? 1 : 0), updatedAt: new Date(), updatedBy: by };
  const conflict = new HttpError(409, 'The flyer was changed somewhere else. Nothing was saved. Check it and save again.');
  const saved = await BoostSettings.findOneAndUpdate(
    { _id: 'boost', 'flyer.updatedAt': seenUpdatedAt === null ? { $exists: false } : new Date(seenUpdatedAt) }, { $set: { flyer } },
    // Only the first save may have to make the document. timestamps: see the model.
    { upsert: seenUpdatedAt === null, setDefaultsOnInsert: true, runValidators: true, timestamps: false, returnDocument: 'after' },
  ).select('flyer').lean().catch((error: { code?: number }) => { throw error.code === 11000 ? conflict : error; });
  if (!saved) throw conflict;
  return flyerOf(saved.flyer);
}

/**
 * The flyer for the owner of a business, or null. can: what could be bought now. running: the kinds with a boost running;
 * their button opens the running boosts instead.
 */
export async function sellerFlyer(flyer: Flyer, vendorId: Types.ObjectId, can: Record<Kind, boolean>, running: ReadonlySet<Kind>) {
  const offered = KINDS.filter((kind) => flyer[kind].enabled);
  if (!flyer.enabled || !offered.some((kind) => can[kind] && !running.has(kind))) return null;
  if (!await Vendor.exists({ _id: vendorId, ...availableVendorStatus })) return null;
  return {
    headline: flyer.headline, description: flyer.description, image: flyer.image, wide: flyer.wide, version: flyer.version,
    buttons: offered.filter((kind) => can[kind] || running.has(kind))
      .map((kind) => (running.has(kind) ? { kind, label: VIEW_LABELS[kind], to: 'view' as const } : { kind, label: flyer[kind].label, to: 'boost' as const })),
  };
}
