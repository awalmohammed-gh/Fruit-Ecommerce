import "dotenv/config";

import mongoose from "mongoose";
import { createApp } from "./app.js";
import { connectDatabase, databaseUnreachable } from "./config/database.js";
import { connectCloudinary } from "./config/cloudinary.js";
import { cancelUnconfirmedOrders } from "./services/orders.js";
import { sweepPreorders } from "./services/preorderFulfilment.js";
import { remindBrands } from "./services/brandPay.js";
import { mailResults } from "./services/brandResults.js";
import { remindBoosts } from "./services/boostReminders.js";
import { scanPendingDocuments } from "./services/uploadedFiles.js";
import { safeMessage } from "./services/securityLog.js";

// A short network drop while starting should not leave the API off until someone restarts it, so it tries 5 times.
async function connectWithRetries() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await connectDatabase(process.env.MONGODB_URI, process.env.MONGODB_DB_NAME?.trim() || undefined);
    } catch (error) {
      if (attempt === 5 || !databaseUnreachable(error)) throw error;
      console.error(`The database did not answer in time (${error.name}). Trying again in 5 seconds (${attempt} of 4)`);
      await mongoose.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

async function start() {
  const app = createApp();
  await connectWithRetries();
  connectCloudinary();
  const port = Number(process.env.PORT || 5000);
  const server = app.listen(port, () => console.log(`GreenFarm API ready on port ${port}`));
  // Every 15 minutes: cancel orders nobody confirmed in time and return their stock (config/orderLimits.ts).
  const sweep = () => cancelUnconfirmedOrders()
    .then((count) => { if (count) console.log(`Cancelled ${count} unconfirmed order${count === 1 ? "" : "s"}`); })
    .catch(() => console.error("Unable to cancel unconfirmed orders"))
    // Pre-orders: finishes interrupted updates and reports dates that passed (services/preorderFulfilment.ts).
    .then(() => sweepPreorders())
    .catch(() => console.error("Unable to check pre-orders"))
    // Only in production: a developer's own computer would send brands links to itself.
    .then(() => process.env.NODE_ENV === "production" ? remindBrands() : 0)
    .catch(() => console.error("Unable to remind brands"))
    // Brands whose advert has just started or ended get their results link, once each.
    .then(() => process.env.NODE_ENV === "production" ? mailResults() : 0)
    .catch(() => console.error("Unable to email brands their results"))
    // Sellers whose boost ends within a day, or has just ended. In production only, where web push is set up.
    .then(() => process.env.NODE_ENV === "production" ? remindBoosts() : 0)
    .catch(() => console.error("Unable to remind sellers about boosts"))
    // Documents stored while no malware scanner was available are scanned once one is configured.
    .then(() => scanPendingDocuments())
    .catch(() => console.error("Unable to scan pending documents"));
  void sweep();
  const sweeper = setInterval(sweep, 15 * 60_000);
  const stop = () => { clearInterval(sweeper); server.close(() => { void mongoose.disconnect().then(() => process.exit(0)); }); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
start().catch(async (error: unknown) => {
  const message = error instanceof Error && /^(JWT_|ADMIN_EMAIL|ADMIN_LOGIN_PATH|MONGODB_URI|MONGODB_MAX_POOL_SIZE|SLOW_REQUEST_MS|Use MongoDB|Invalid COOKIE|COOKIE_SAME_SITE|CLIENT_ORIGIN|TRUST_PROXY)/.test(error.message)
    // Anything else (most often the database: unreachable, a wrong password, or this computer's address missing from
    // Atlas's IP access list) is shown with its cause, redacted: no credentials, emails or keys (safeMessage).
    ? error.message : `Check your database connection and environment configuration. Cause: ${error instanceof Error ? error.name : "Error"}: ${safeMessage(error)}`;
  console.error("Unable to start GreenFarm API:", message);
  await mongoose.disconnect();
  process.exitCode = 1;
});
