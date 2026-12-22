/**
 * The guest's Recently Viewed list as plain data (no browser or network), so tests/recently-viewed.test.ts can run it
 * under Node. Used by utils/recentlyViewed.ts, which keeps the list in localStorage.
 * At most RECENT_LIMIT product IDs with the time each was opened, newest first.
 */
export const RECENT_LIMIT = 20;
export interface Seen { id: string; at: number }

export const productId = /^[a-f\d]{24}$/i;

/** Puts a product at the front, without repeats, keeping at most RECENT_LIMIT. */
export function withView(list: Seen[], id: string, at: number): Seen[] {
  return [{ id, at }, ...list.filter((entry) => entry.id !== id)].slice(0, RECENT_LIMIT);
}

/** The saved list, ignoring anything that isn't a list of { id, at } (an old or edited value). */
export function parseRecent(raw: string | null): Seen[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is Seen => !!entry && typeof entry === "object" && typeof entry.id === "string" && productId.test(entry.id) && Number.isFinite(entry.at))
      .slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}
