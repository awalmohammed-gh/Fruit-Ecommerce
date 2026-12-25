import express, { type Response } from "express";
import { waitUntil } from "@vercel/functions";
import { createApp } from "./app.js";
import { openDatabase, prepareDatabase } from "./config/database.js";
import { connectCloudinary } from "./config/cloudinary.js";
import { cancelUnconfirmedOrders } from "./services/orders.js";
import { sweepPreorders } from "./services/preorderFulfilment.js";
import { remindBrands } from "./services/brandPay.js";
import { mailResults } from "./services/brandResults.js";
import { remindBoosts } from "./services/boostReminders.js";
import { sendFinanceSummary } from "./services/financeSummary.js";
import { scanPendingDocuments } from "./services/uploadedFiles.js";
import { safeMessage } from "./services/securityLog.js";
import { extraDatabaseRights, isLiveDeployment, markLiveDatabase } from "./config/liveDatabase.js";

// Vercel entry point (the backend service's entrypoint in vercel.json). There is no long-running process, so the
// database connection is opened once per instance and reused, and the unconfirmed-order sweep that server.ts runs
// every 15 minutes runs at most that often per instance, after the response has been sent.
//
// Cold starts: a request only waits for the connection itself (openDatabase). Index checks and one-off data
// fixes (prepareDatabase) find nothing to do on an existing database but cost many round trips and connections, so
// they run once per instance after the first response has been sent, instead of in front of it or alongside it.
let ready: Promise<void> | undefined;
let prepared = false;
let prepareAgainAt = 0;
let lastSweep = 0;
let checkedLive = false;

// Only on the live site, once per instance: marks its database as live, so a developer's computer and helper scripts
// don't use it by accident, and warns when the database user may do more than it needs (config/liveDatabase.ts, GF-03).
async function liveDatabaseChecks() {
  await markLiveDatabase().catch((error: unknown) => console.error("Unable to mark the live database:", safeMessage(error)));
  const extra = await extraDatabaseRights().catch(() => null);
  if (extra?.length) console.warn(`The database user can do more than GreenFarm needs (${extra.join(", ")}). Give the live site a user with readWrite on this database only (LAUNCH_CHECKLIST.md).`);
}

function connect() {
  ready ??= openDatabase(process.env.MONGODB_URI, process.env.MONGODB_DB_NAME?.trim() || undefined, { autoIndex: false })
    .then(() => connectCloudinary())
    .catch((error: unknown) => { ready = undefined; throw error; });
  return ready;
}

// Background work for this instance. Registered with waitUntil while the request's context is current, but it only
// starts once the response is done, so it never competes with the request for database connections.
function afterResponse(res: Response, task: () => Promise<unknown>) {
  waitUntil(new Promise<void>((resolve) => res.once("close", resolve)).then(task));
}

const server = express();
server.disable("x-powered-by");
server.use(async (req, res, next) => {
  // The app's CORS middleware answers preflights before any database-backed handler.
  if (req.method === "OPTIONS") return next();
  try {
    await connect();
  } catch (error) {
    console.error("Unable to connect to the database:", safeMessage(error));
    res.status(503).json({ message: "Service temporarily unavailable" });
    return;
  }
  if (!prepared && Date.now() >= prepareAgainAt) {
    prepared = true;
    afterResponse(res, () => prepareDatabase().catch((error: unknown) => {
      // Later, not with the next request: what failed (a row an index can't accept) needs a person, and every try
      // costs dozens of round trips to the database.
      prepared = false;
      prepareAgainAt = Date.now() + 15 * 60_000;
      console.error("Unable to prepare the database:", safeMessage(error));
    }));
  }
  if (!checkedLive && isLiveDeployment()) {
    checkedLive = true;
    afterResponse(res, liveDatabaseChecks);
  }
  if (Date.now() - lastSweep > 15 * 60_000) {
    lastSweep = Date.now();
    afterResponse(res, () => cancelUnconfirmedOrders()
      .then((count) => { if (count) console.log(`Cancelled ${count} unconfirmed order${count === 1 ? "" : "s"}`); })
      .catch(() => console.error("Unable to cancel unconfirmed orders"))
      // Pre-orders: finishes interrupted updates and reports dates that passed (services/preorderFulfilment.ts).
      .then(() => sweepPreorders())
      .catch(() => console.error("Unable to check pre-orders"))
      // Brands whose advert ends within three days are told once how to renew it.
      .then(() => remindBrands())
      .catch(() => console.error("Unable to remind brands"))
      // Brands whose advert has just started or ended get their results link, once each.
      .then(() => mailResults())
      .catch(() => console.error("Unable to email brands their results"))
      // Sellers whose boost ends within a day, or has just ended, are told once.
      .then(() => remindBoosts())
      .catch(() => console.error("Unable to remind sellers about boosts"))
      // Each Monday, last week's payments and refunds to the Super Admin.
      .then(() => sendFinanceSummary())
      .catch(() => console.error("Unable to send the weekly money summary"))
      // Documents stored while no malware scanner was available are scanned once one is configured.
      .then(() => scanPendingDocuments())
      .catch(() => console.error("Unable to scan pending documents")));
  }
  next();
});
server.use(createApp());

export default server;
