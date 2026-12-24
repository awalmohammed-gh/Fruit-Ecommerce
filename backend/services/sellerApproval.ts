/**
 * Approving a seller application: the final gateway to selling (seller onboarding redesign, step 15).
 * Module: seller onboarding. Called by controllers/adminSellerApplicationController.ts (POST …/:id/approve,
 * vendors:manage). Depends on models SellerApplication, Vendor, VendorMembership, VendorActivity and User, and on
 * services/sellerApplication.ts (completeness), notifications.ts and sellerEmails.ts.
 *
 * In one MongoDB transaction:
 *   1. Claim the application by raising its revision, so a second approval running at the same time conflicts and
 *      retries instead of both creating a vendor.
 *   2. Idempotency: an application already approved returns its vendor unchanged (200, no second email).
 *   3. Check the move is allowed (pending or under review), the applicant's account is active, and every section is
 *      still complete (categories may have been switched off since submission).
 *   4. Create the vendor (a new unique ID, approved and active, profile complete) with the public profile, the
 *      private administration data and the agreements; or, for an application replacing a business turned down
 *      before the redesign, update that vendor in place (same ID and shop address).
 *   5. Give the applicant the owner membership (upsert on the unique vendor+user pair, so never twice).
 *   6. Record the vendor activity, mark the application approved with the time and operator, release the shop
 *      address claim (the vendor's unique slug now holds it) and create the applicant's in-app notification.
 * The approval email goes out only after the commit; a mail failure never undoes an approval.
 * Security: the vendor's owner is the application's user ID from the database, never anything from the request.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { HttpError } from '../middleware/errors.js';
import SellerApplication, { canMoveApplication } from '../models/SellerApplication.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import { createNotification } from './notifications.js';
import { applicationProblems } from './sellerApplication.js';
import { sellerEmailSettings, sendApplicationEmail } from './sellerEmails.js';
import { sameText } from '../config/filledIndex.js';

interface Operator { _id: string; email: string }
type ApplicationRecord = NonNullable<Awaited<ReturnType<typeof claim>>>;

const claim = (id: Types.ObjectId, session: ClientSession) =>
  SellerApplication.findOneAndUpdate({ _id: id }, { $inc: { revision: 1 } }, { session, returnDocument: 'after' }).lean();

/** The vendor's public profile and private registry data, from the approved application. */
function vendorFields(application: ApplicationRecord, categoryName: string, now: Date, operator: Operator) {
  const { business, location, categories, verification, agreements } = application;
  const seller = agreements?.find((item) => item.key === 'seller-terms');
  return {
    public: {
      name: business!.name, description: business!.description, logo: business?.logo?.url ?? '', coverImage: business?.cover?.url ?? '',
      location: `${location!.city}, ${location!.region}`, businessCategory: categoryName,
      categories: [categories!.primary, ...(categories?.additional ?? [])], businessType: business!.type,
      applicationId: application._id,
      brandAssets: { logoPublicId: business?.logo?.publicId || undefined, coverPublicId: business?.cover?.publicId || undefined },
      status: 'approved', operationalStatus: 'active', profileCompletedAt: now,
    },
    administration: {
      email: location!.businessEmail, phone: location!.businessPhone, whatsapp: location!.whatsapp || undefined,
      alternativePhone: location!.alternativePhone || undefined,
      registrationNumber: business!.registrationNumber || undefined, registrationCountry: business!.registrationNumber ? 'GH' : undefined,
      // GreenFarm checked the documents during this review.
      verificationStatus: 'verified', reviewedAt: now, reviewedBy: operator.email,
      country: 'GH', region: location!.region, city: location!.city, address: location!.address,
      digitalAddress: location!.digitalAddress || undefined, pickupNotes: location!.pickupNotes || undefined, operationType: location!.operationType,
      termsAcceptedAt: seller?.acceptedAt, termsVersion: seller?.version,
      agreements: agreements ?? [], documents: verification?.documents?.length ? verification.documents : undefined,
    },
  };
}

/**
 * Approves an application and activates the seller.
 * @param id the application's ID (from the admin route, checked as an ObjectId by the controller).
 * @param operator the signed-in platform operator, recorded as the decision maker.
 * @param categories active category slugs and names (controllers pass selectableCategories()).
 * @returns { application, vendor, alreadyApproved }.
 * @throws HttpError 404 unknown application; 409 not awaiting a decision, incomplete, account inactive, shop address or
 *   email already used by another seller.
 */
export async function approveApplication(id: Types.ObjectId, operator: Operator, categories: Map<string, string>) {
  const result = await mongoose.connection.transaction(async (session) => {
    const application = await claim(id, session);
    if (!application) throw new HttpError(404, 'Application not found');
    if (application.status === 'approved' && application.vendorId) {
      const vendor = await Vendor.findById(application.vendorId).select('slug name').session(session).lean();
      return { application, vendor: vendor!, alreadyApproved: true };
    }
    if (!canMoveApplication(application.status, 'approved', 'admin'))
      throw new HttpError(409, application.status === 'draft' ? 'This application hasn\u2019t been submitted yet' : 'This application isn\u2019t awaiting a decision');
    const user = await User.findById(application.userId).select('email emailVerifiedAt isActive').session(session).lean();
    if (!user || user.isActive === false) throw new HttpError(409, 'The applicant\u2019s account is no longer active, so the application can\u2019t be approved');
    const problems = applicationProblems(application, {
      emailVerified: !sellerEmailSettings().email || Boolean(user.emailVerifiedAt), categories: new Set(categories.keys()),
    });
    const incomplete = Object.entries(problems).filter(([, problem]) => problem);
    if (incomplete.length) throw new HttpError(409, `This application is incomplete (${incomplete.map(([, problem]) => problem).join(' ')}). Request changes instead.`, { sections: problems });

    const now = new Date();
    const slug = application.business!.slug!;
    const fields = vendorFields(application, categories.get(application.categories!.primary!) ?? '', now, operator);
    let vendor;
    if (application.replacesVendorId) {
      vendor = await Vendor.findOne({ _id: application.replacesVendorId, ownerId: application.userId, status: 'rejected' })
        .select('+administration +ownerId +reviewReason').session(session);
      if (!vendor) throw new HttpError(409, 'The earlier business this application replaces has changed. Reload and review it again.');
      vendor.set({ ...fields.public, reviewReason: undefined });
      for (const [key, value] of Object.entries(fields.administration)) vendor.set(`administration.${key}`, value);
      await vendor.save({ session });
    } else {
      if (await Vendor.exists({ slug }).session(session)) throw new HttpError(409, 'Another business now uses this shop address. Request changes so the applicant can choose another.');
      if (await Vendor.exists({ $or: [{ registrationEmail: sameText(user.email) }, { 'administration.email': user.email }] }).session(session))
        throw new HttpError(409, 'The applicant\u2019s email is already associated with another seller');
      // A new vendor with a new unique ID. Its owner and registration email come from the application's user.
      vendor = new Vendor();
      vendor.set({ ...fields.public, slug, ownerId: application.userId, registrationEmail: user.email, selfService: true, administration: fields.administration });
      await vendor.save({ session });
    }
    // One owner grant per vendor and user (unique pair): approving again can never add a second one.
    await VendorMembership.updateOne({ vendorId: vendor!._id, userId: application.userId },
      { $setOnInsert: { role: 'owner', status: 'active', active: true } }, { upsert: true, session });
    await VendorActivity.create([{
      vendorId: vendor!._id, actor: operator.email, platformActorId: operator._id,
      action: application.replacesVendorId ? 'status-changed' : 'created', status: 'approved', operationalStatus: 'active',
    }], { session });
    const saved = await SellerApplication.findOneAndUpdate({ _id: application._id, revision: application.revision }, {
      $set: {
        status: 'approved', vendorId: vendor!._id, approvedAt: now,
        decision: { outcome: 'approved', decidedAt: now, decidedBy: operator._id, decidedByEmail: operator.email },
      },
      $unset: { slugClaim: 1, changeRequest: 1 },
      $push: { history: { action: 'approved', from: application.status, to: 'approved', actor: 'admin', actorId: operator._id, actorEmail: operator.email, at: now } },
    }, { session, returnDocument: 'after' }).lean();
    if (!saved) throw new HttpError(409, 'This application changed during approval. Reload and try again.');
    await createNotification({
      audience: 'individual', recipientAccount: 'customer', recipient: String(application.userId), type: 'vendor-application',
      title: 'Your seller application has been approved',
      message: `Congratulations! ${saved.business?.name} is approved to sell on GreenFarm. Open your seller dashboard to add your first products.`,
      link: `/seller/${slug}`,
    }, session);
    return { application: saved, vendor: { _id: vendor!._id, slug: vendor!.slug, name: vendor!.name }, alreadyApproved: false };
  });
  if (!result.alreadyApproved) void sendApplicationEmail(result.application, 'approved', { vendorSlug: result.vendor.slug });
  return result;
}
