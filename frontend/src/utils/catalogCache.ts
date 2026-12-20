/**
 * A short memory of product lists for the catalogue pages. Feature: marketplace discovery. Module: utils; used by
 * hooks/useCatalogResults.ts (the products page) and hooks/useCatalogPrefetch.ts (links the shopper is about to open).
 *
 * - remember(key, load): an answer under 30 seconds old is used as it is; otherwise one request is made (a request
 *   already on its way is shared, never repeated) and its answer kept.
 * - peek(key): an answer under 10 minutes old, to show at once while a newer one loads.
 * - prefetch(key, load): remember() for a list the shopper is likely to open next; a failure is ignored.
 * At most 40 lists are kept, the least recently used leaving first. Only public lists, the same for every shopper,
 * are kept, and only in memory: nothing is written to the browser's storage, and a reload starts empty.
 * Plain functions with no React, so they are unit tested in tests/catalog-cache.test.ts.
 */
export const FRESH_MS = 30_000;
export const KEEP_MS = 10 * 60_000;
export const MAX_LISTS = 40;

interface Entry { at: number; data?: unknown; pending?: Promise<unknown> }

/** A memory with its own clock (tests pass one); the app uses `catalogCache` below. */
export function createCatalogCache(now: () => number = Date.now) {
  const entries = new Map<string, Entry>();
  // A Map keeps insertion order, so the first key is the least recently used.
  const keep = (key: string, entry: Entry) => {
    entries.delete(key);
    entries.set(key, entry);
    while (entries.size > MAX_LISTS) entries.delete(entries.keys().next().value!);
  };

  const remember = <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const entry = entries.get(key);
    if (entry?.pending) return entry.pending as Promise<T>;
    if (entry && entry.data !== undefined && now() - entry.at < FRESH_MS) {
      keep(key, entry);
      return Promise.resolve(entry.data as T);
    }
    const pending: Promise<T> = load().then(
      (data) => { keep(key, { at: now(), data }); return data; },
      (error: unknown) => {
        // A failed request leaves the older answer, if any, as it was.
        const current = entries.get(key);
        if (current?.pending === pending) {
          if (current.data === undefined) entries.delete(key);
          else keep(key, { at: current.at, data: current.data });
        }
        throw error;
      },
    );
    keep(key, { at: entry?.at ?? 0, data: entry?.data, pending });
    return pending;
  };

  const peek = <T>(key: string): T | undefined => {
    const entry = entries.get(key);
    return entry && entry.data !== undefined && now() - entry.at < KEEP_MS ? entry.data as T : undefined;
  };

  const prefetch = <T>(key: string, load: () => Promise<T>) => { void remember(key, load).catch(() => {}); };

  return { remember, peek, prefetch };
}

export const catalogCache = createCatalogCache();
