/**
 * Safety catches for the live site's database (security audit GF-03). Module: configuration.
 *
 * Until launch a developer's computer may share the live site's database on purpose. These catches make that a
 * deliberate choice each time instead of something that happens by itself:
 *
 * - The live site (Vercel's production deployment, serverless.ts) marks its database as live: one record in the
 *   `deployment` collection. Nothing else in the database changes.
 * - A local server (server.ts) refuses to start on a database marked live, unless the computer's own backend/.env says
 *   ALLOW_LIVE_DATABASE=yes. With it, it says so at start, and new customers there still need the emailed code.
 * - Helper scripts (backend/scripts) only change a database marked live when the command says --live-database.
 * - The live site writes a warning to its logs when its database user may do more than read and write this one database.
 *
 * The real separation (a new database for the live site, its password only in Vercel, another for this computer) is
 * done at launch: LAUNCH_CHECKLIST.md.
 */
import mongoose from "mongoose";

type DeploymentRecord = { _id: string; role: "live"; markedAt: Date };
const record = () => mongoose.connection.db!.collection<DeploymentRecord>("deployment");

/** Whether this process is the live site itself: Vercel's production deployment, not a preview or a computer. */
export const isLiveDeployment = (env: NodeJS.ProcessEnv = process.env) => env.VERCEL_ENV === "production";

/** Marks the connected database as the live site's. Changes nothing when it already is (one round trip). */
export async function markLiveDatabase() {
  await record().updateOne({ _id: "database" }, { $setOnInsert: { role: "live", markedAt: new Date() } }, { upsert: true });
}

/** Whether the connected database was marked by the live site. */
export async function isLiveDatabase() {
  return (await record().findOne({ _id: "database" }))?.role === "live";
}

/** The explicit "yes" a computer gives in its own backend/.env to use the live database. */
export const liveDatabaseAllowed = (env: NodeJS.ProcessEnv = process.env) => env.ALLOW_LIVE_DATABASE?.trim().toLowerCase() === "yes";

/**
 * For a local server: refuses a live database without ALLOW_LIVE_DATABASE=yes. True when it is the live database and
 * allowed, so the caller warns and keeps sign-ups behind the emailed code.
 */
export async function checkLocalDatabase(env: NodeJS.ProcessEnv = process.env) {
  if (!(await isLiveDatabase())) return false;
  if (!liveDatabaseAllowed(env)) {
    throw new Error("ALLOW_LIVE_DATABASE is not set, and MONGODB_URI names the live site's database. Use a development database, "
      + "or add ALLOW_LIVE_DATABASE=yes to backend/.env to work on live data on purpose (until launch only).");
  }
  return true;
}

/**
 * For a helper script about to change data: refuses a live database unless the command says --live-database.
 * Dry runs (no change) are not stopped.
 */
export async function checkScriptDatabase(args: readonly string[], changes: boolean) {
  const live = await isLiveDatabase();
  if (live && changes && !args.includes("--live-database"))
    throw new Error("This is the live site's database. Add --live-database to the command to change it on purpose.");
  return live;
}

// Roles the app's database user may hold: read and write, on the app's own database only.
const ENOUGH = new Set(["read", "readWrite"]);
/**
 * The database user's roles beyond what the app needs, as "role@database"; empty when it holds only readWrite or read on
 * this database. Role names only: never the user name or a password.
 */
export async function extraDatabaseRights() {
  const status = await mongoose.connection.db!.admin().command({ connectionStatus: 1 });
  return rightsBeyond(status.authInfo?.authenticatedUserRoles ?? [], mongoose.connection.name);
}
/** The roles that go beyond read or readWrite on `own`, the app's database. */
export const rightsBeyond = (roles: readonly { role: string; db: string }[], own: string) =>
  roles.filter(({ role, db }) => !ENOUGH.has(role) || db !== own).map(({ role, db }) => `${role}@${db}`);
