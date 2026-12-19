/**
 * Readiness check for basic monitoring (Phase 18). GET /api/health only says the API process answers;
 * GET /api/health/ready (app.ts) also asks the database to answer, so an uptime monitor can tell "the API is up
 * but can't reach MongoDB" from "everything works", and see how long one database round trip takes.
 */
import mongoose from 'mongoose';

export type DatabaseHealth = { up: true; latencyMs: number } | { up: false };

/** One `ping` round trip, given up after `timeoutMs`. Reports only up/down and the time: no hosts or versions. */
export async function databaseHealth(timeoutMs = 2000): Promise<DatabaseHealth> {
  const db = mongoose.connection.db;
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected || !db) return { up: false };
  const started = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      db.admin().command({ ping: 1 }),
      new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('ping timed out')), timeoutMs); }),
    ]);
    return { up: true, latencyMs: Math.round(performance.now() - started) };
  } catch {
    return { up: false };
  } finally {
    clearTimeout(timer);
  }
}
