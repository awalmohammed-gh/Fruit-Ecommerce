/**
 * Work to do only once a transaction has been saved, such as giving returned goods to the next pre-order.
 * Module: shared by services/orders.ts (transaction runs it) and whoever queues work inside one.
 *
 * A change that is rolled back runs nothing, and a retried transaction starts its list again (the same rule as
 * services/orderEmails.ts). Tasks run in the background, so they never hold up the person who caused them; each must
 * therefore be safe to run twice and to pick up later (services/preorderFulfilment.ts sweepPreorders does).
 */
import type { ClientSession } from 'mongoose';
import { inBackground } from './background.js';

const queues = new WeakMap<ClientSession, Map<string, () => Promise<unknown>>>();

export const startAfterCommit = (session: ClientSession) => { queues.set(session, new Map()); };
/** Queues `task` once per `key`, so an order with two lines of one option asks for it once. */
export const afterCommit = (session: ClientSession, key: string, task: () => Promise<unknown>) => { queues.get(session)?.set(key, task); };
export function runAfterCommit(session: ClientSession) {
  const tasks = queues.get(session);
  queues.delete(session);
  for (const [key, task] of tasks ?? []) void inBackground(key, task);
}
