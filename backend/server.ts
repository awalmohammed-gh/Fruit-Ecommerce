import "dotenv/config";

import mongoose from "mongoose";
import { createApp } from "./app.js";
import { connectDatabase } from "./config/database.js";
import { connectCloudinary } from "./config/cloudinary.js";
import { cancelUnconfirmedOrders } from "./services/orders.js";
import { sweepPreorders } from "./services/preorderFulfilment.js";
import { scanPendingDocuments } from "./services/uploadedFiles.js";
import { safeMessage } from "./services/securityLog.js";


async function start() {
  const app = createApp();
  await connectDatabase(process.env.MONGODB_URI, process.env.MONGODB_DB_NAME?.trim() || undefined);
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
