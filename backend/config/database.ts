/** Opens the shared application database and prepares the marketplace models and indexes. */
import mongoose from "mongoose";
import Vendor, { ensureGreenFarmVendor } from "../models/Vendor.js";
import VendorMembership from "../models/VendorMembership.js";
import VendorActivity from "../models/VendorActivity.js";
import AdminSettings from "../models/AdminSettings.js";
import PlatformAccessEvent from "../models/PlatformAccessEvent.js";
import PlatformOperation from "../models/PlatformOperation.js";
import UploadedFile from "../models/UploadedFile.js";
import { greenFarmOwnership } from "./vendorOwnership.js";
import User from "../models/User.js";
import Address from "../models/Address.js";
import Product from "../models/Product.js";
import Category from "../models/Category.js";
import Order from "../models/Order.js";
import CustomerOrder from "../models/CustomerOrder.js";
import DeliveryRate from "../models/DeliveryRate.js";
import DeliverySettings from "../models/DeliverySettings.js";
import BoostCount from "../models/BoostCount.js";
import BoostSettings from "../models/BoostSettings.js";
import Brand from "../models/Brand.js";
import BrandCampaign from "../models/BrandCampaign.js";
import BrandCount from "../models/BrandCount.js";
import BrandEnquiry from "../models/BrandEnquiry.js";
import BrandSettings from "../models/BrandSettings.js";
import ProductBoost from "../models/ProductBoost.js";
import RecentView from "../models/RecentView.js";
import StoreBoost from "../models/StoreBoost.js";
import RiderHandIn from "../models/RiderHandIn.js";
import MomoPayment from "../models/MomoPayment.js";
import RiderPaymentSettings from "../models/RiderPaymentSettings.js";
import RiderShortage from "../models/RiderShortage.js";
import FinanceSettings from "../models/FinanceSettings.js";
import CommissionRate from "../models/CommissionRate.js";
import SellerPayout from "../models/SellerPayout.js";
import SellerPayoutDetails from "../models/SellerPayoutDetails.js";
import SellerAdjustment from "../models/SellerAdjustment.js";
import Refund from "../models/Refund.js";
import VendorFollow from "../models/VendorFollow.js";
import WishlistItem from "../models/WishlistItem.js";
import VendorStanding from "../models/VendorStanding.js";
import SellingUnit from "../models/SellingUnit.js";
import ProductType from "../models/ProductType.js";
import DeliveryPartner from "../models/DeliveryPartner.js";
import DeliveryAssignment from "../models/DeliveryAssignment.js";
import Review from "../models/Review.js";
import Session from "../models/Session.js";
import RateLimit from "../models/RateLimit.js";
import PasswordReset from "../models/PasswordReset.js";
import Notification, { NotificationCounter } from "../models/Notification.js";
import NotificationReceipt from "../models/NotificationReceipt.js";
import PushSubscription from "../models/PushSubscription.js";
import StockArrival from "../models/StockArrival.js";
import ListingReport from "../models/ListingReport.js";
import SellerApplicationDraft from "../models/SellerApplicationDraft.js";
import PromotionCampaign from "../models/PromotionCampaign.js";
import Banner from "../models/Banner.js";
import Cart from "../models/Cart.js";
import PendingSignup from "../models/PendingSignup.js";
import SellerApplication from "../models/SellerApplication.js";
import SiteContent from "../models/SiteContent.js";
import { safeMessage } from "../services/securityLog.js";
// dbName overrides the database in the URI; without either, MongoDB silently uses "test".
// The full startup: connect, then make sure indexes and one-off data fixes are in place. The long-running
// server (server.ts) and the tests wait for all of it before serving.
// autoIndex false: otherwise every model checks its indexes the moment the connection opens, over a hundred requests
// at once for the pool's 10 connections. On a slow network the last ones waited longer than waitQueueTimeoutMS and the
// server stopped with MongoWaitQueueTimeoutError. prepareDatabase does the same checks, a few models at a time.
export async function connectDatabase(
  uri: string | undefined,
  dbName?: string,
) {
  await openDatabase(uri, dbName, { autoIndex: false });
  await prepareDatabase();
}

/**
 * The connection pool of one API instance (Phase 18, MARKETPLACE_PHASE_18_SCALABILITY.md).
 *
 * Every API instance (a Vercel function instance, or one `npm start` process) keeps its own pool, and the database
 * counts connections across all of them: a free Atlas M0 cluster accepts 500 in total. The driver's default of
 * 100 per instance would let five busy instances use all of them, so later instances could not connect at all.
 * - maxPoolSize 10 (MONGODB_MAX_POOL_SIZE overrides it, 1 to 100): one request uses one connection at a time (a
 *   transaction holds one until it commits), so 10 serves 10 requests' queries at once per instance, far more
 *   than one serverless instance receives.
 * - maxIdleTimeMS 60 s: connections an idle instance no longer needs are closed instead of being held until
 *   the platform freezes or ends the instance.
 * - waitQueueTimeoutMS 10 s: when every connection is busy, a request waits at most this long for one, then fails
 *   with a 503 (middleware/errors.ts) instead of waiting until the platform's own time limit ends it.
 */
export function poolOptions(value = process.env.MONGODB_MAX_POOL_SIZE) {
  const setting = value?.trim();
  const maxPoolSize = setting ? Number(setting) : 10;
  if (!Number.isInteger(maxPoolSize) || maxPoolSize < 1 || maxPoolSize > 100)
    throw new Error("MONGODB_MAX_POOL_SIZE must be a whole number from 1 to 100");
  return { maxPoolSize, minPoolSize: 0, maxIdleTimeMS: 60_000, waitQueueTimeoutMS: 10_000 };
}

/**
 * Opens the connection and prepares data and uniqueness constraints needed before serving requests.
 * This is the critical path of a serverless cold start (serverless.ts), so it costs as few round trips as possible.
 * autoIndex false: Mongoose otherwise starts building every model's indexes the moment it connects, and each of
 * those calls opens another connection to the database, competing with the request's own queries.
 * prepareDatabase builds the remaining indexes explicitly, after the response.
 */
export async function openDatabase(
  uri: string | undefined,
  dbName?: string,
  { autoIndex = true } = {},
) {
  if (!uri) throw new Error("MONGODB_URI is required");
  // autoCreate follows autoIndex: it too sends one request per model on connect (createIndexes creates them later).
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    ...poolOptions(),
    autoIndex,
    autoCreate: autoIndex,
    ...(dbName && { dbName }),
  });
  // One after the other on the connection just opened: run side by side, the second would wait for a new connection
  // (TLS and sign-in, several round trips) instead of one round trip.
  const topology = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!topology.setName && topology.msg !== "isdbgrid")
    throw new Error(
      "Use MongoDB Atlas or a replica set for atomic address updates",
    );
  await NotificationCounter.updateOne(
    { _id: "feed" },
    { $setOnInsert: { value: 0 } },
    { upsert: true },
  );
  // Private vendor routes depend on unique slugs and grants, including the first serverless request.
  if (autoIndex)
    await Promise.all([
      Vendor.init(),
      VendorMembership.init(),
      AdminSettings.init(),
    ]);
  else
    await Promise.all([
      Vendor.createIndexes(),
      VendorMembership.createIndexes(),
      AdminSettings.createIndexes(),
    ]);
  await ensureGreenFarmVendor();
}

/**
 * Runs `work` for every item, at most five at once: half of the default pool, so no check waits in the queue for a
 * connection and requests served meanwhile (serverless.ts) still find one.
 */
async function fewAtATime<T>(items: T[], work: (item: T) => Promise<unknown>) {
  const waiting = [...items];
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let item = waiting.shift(); item; item = waiting.shift())
        await work(item);
    }),
  );
}

/** True when the database could not be reached in time, as opposed to a wrong password, setting or piece of data. */
export function databaseUnreachable(error: unknown): error is Error {
  return error instanceof Error && /^(MongoNetwork|MongoServerSelection|MongoWaitQueueTimeout|MongooseServerSelection)/.test(error.name);
}

/** Runs one named part of the preparation. */
type Step = (name: string, work: () => Promise<unknown>) => Promise<unknown>;

/**
 * Indexes and one-off data fixes. Every step is idempotent and, on an existing database, finds nothing to do,
 * yet it costs dozens of round trips and several connections; serverless.ts therefore runs it once per instance,
 * after the first response has been sent.
 *
 * A step that fails (say, older rows that a unique index can't accept) doesn't stop the others: every other collection
 * still gets its indexes, and the error thrown at the end names what failed. Only an unreachable database stops at once.
 */
export async function prepareDatabase() {
  // With autoIndex off init() skips the indexes, so they are built explicitly.
  const autoIndex = mongoose.connection.get("autoIndex") !== false;
  const failed: string[] = [];
  let cause = "";
  const step: Step = async (name, work) => {
    try {
      await work();
    } catch (error) {
      if (databaseUnreachable(error)) throw error;
      failed.push(name);
      cause ||= safeMessage(error);
    }
  };
  await fewAtATime<mongoose.Model<any>>(
    [
      VendorActivity,
      PlatformAccessEvent,
      PlatformOperation,
      UploadedFile,
      SellerApplicationDraft,
      User,
      Address,
      Product,
      Category,
      CustomerOrder,
      Order,
      DeliveryAssignment,
      DeliveryRate,
      DeliverySettings,
      BoostCount,
      BoostSettings,
      Brand,
      BrandCampaign,
      BrandCount,
      BrandEnquiry,
      BrandSettings,
      ProductBoost,
      RecentView,
      StoreBoost,
      RiderHandIn,
      MomoPayment,
      RiderPaymentSettings,
      RiderShortage,
      FinanceSettings,
      CommissionRate,
      SellerPayout,
      SellerPayoutDetails,
      SellerAdjustment,
      Refund,
      VendorFollow,
      WishlistItem,
      VendorStanding,
      SellingUnit,
      ProductType,
      Review,
      Session,
      RateLimit,
      PasswordReset,
      Notification,
      NotificationReceipt,
      NotificationCounter,
      PushSubscription,
      ListingReport,
      StockArrival,
      PromotionCampaign,
      Banner,
      Cart,
      PendingSignup,
      SellerApplication,
      SiteContent,
    ],
    (model) => step(model.modelName, async () => {
      await model.init();
      if (!autoIndex) await model.createIndexes();
    }),
  );
  // syncIndexes, not init: earlier versions had indexes that must go (a link to User, and a plain unique email
  // that is now unique among live applications only). Older records count as live until replaced.
  await step("DeliveryPartner", async () => {
    await DeliveryPartner.updateMany(
      { replaced: { $exists: false } },
      { $set: { replaced: false } },
    );
    await DeliveryPartner.syncIndexes();
  });
  await addProductSlugs(step);
  if (failed.length)
    throw new Error(`Not prepared: ${failed.join(", ")}. First cause: ${cause}`);
}

// Products created before readable addresses existed get their slug (from the name) once.
export async function addProductSlugs(step: Step = (_name, work) => work()) {
  for (const product of await Product.find({
    slug: { $exists: false },
    ...greenFarmOwnership,
  }))
    await step(`product ${product.name}`, () => product.save());
}
