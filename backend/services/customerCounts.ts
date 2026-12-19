/**
 * Customer account counts for the admin dashboards (Phase 16). Module: platform administration, read-only.
 * Used by: services/platformOverview.ts (the overview's customers block) and controllers/customerController.ts
 * (GET /api/admin/customers/stats).
 * One pass over the users instead of three separate counts. User has no index that would make these counts
 * cheaper, and one is not worth its write cost at today's size (backend/DATABASE_INDEXES.md).
 */
import User from '../models/User.js';

/**
 * Every account, the active ones and those created on or after `since`, in one aggregation.
 * @param since - The start of the "joined" window (the caller decides the month boundary).
 * @returns { total, active, joined }, all 0 when there are no accounts. Reads User (isActive, createdAt).
 */
export async function customerCounts(since: Date) {
  const [counts] = await User.aggregate<{ total: number; active: number; joined: number }>([
    { $group: {
      _id: null,
      total: { $sum: 1 },
      active: { $sum: { $cond: [{ $eq: ['$isActive', true] }, 1, 0] } },
      joined: { $sum: { $cond: [{ $gte: ['$createdAt', since] }, 1, 0] } },
    } },
  ]);
  return { total: counts?.total ?? 0, active: counts?.active ?? 0, joined: counts?.joined ?? 0 };
}
