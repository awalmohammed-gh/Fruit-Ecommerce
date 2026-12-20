/**
 * useCatalogResults: useResource for a catalogue page's product list, with a short memory (utils/catalogCache.ts).
 * Module: hooks; used by pages/Product.tsx.
 *
 * A list seen or loaded ahead (hooks/useCatalogPrefetch.ts) in the last 10 minutes shows at once, without the loading
 * placeholders. When it is over 30 seconds old it is fetched again behind it, and the fresh answer replaces it. If that
 * refresh fails, the remembered list stays on screen instead of an error.
 */
import { useResource } from "./useResource";
import { catalogCache } from "../utils/catalogCache";

export function useCatalogResults<T>(key: string | null, load: () => Promise<T>) {
  const result = useResource(key, () => catalogCache.remember(key!, load));
  const kept = key === null ? undefined : catalogCache.peek<T>(key);
  if (kept !== undefined && (result.loading || result.error)) {
    return { ...result, data: kept, loading: false, error: null, errorStatus: undefined };
  }
  return result;
}
