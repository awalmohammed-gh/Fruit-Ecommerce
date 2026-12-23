/**
 * How the search box compares names with what is typed. Module: storefront discovery; pure functions, used by
 * services/searchSuggestions.ts and services/searchSponsored.ts, so paid and unpaid suggestions match the same way.
 */
/** Lower case, without accents, punctuation as spaces: "Crème-Fraîche " becomes "creme fraiche". */
export const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** How well a name fits (both already plain): 0 the same, 1 starts with it, 2 has words starting with each word, 3 has it anywhere, null no. */
export function fit(name: string, query: string): 0 | 1 | 2 | 3 | null {
  if (!query) return null;
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  const words = name.split(' ');
  if (query.split(' ').every((part) => words.some((word) => word.startsWith(part)))) return 2;
  return name.includes(query) ? 3 : null;
}

const byName = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
/** The entries that fit, best first. equals: the order of equally good ones (by name; `() => 0` keeps the order given). */
export function best<T extends { key: string }>(entries: readonly T[], query: string, limit: number, equals: (a: T, b: T) => number = byName): (T & { rank: number })[] {
  return entries.flatMap((entry) => { const rank = fit(entry.key, query); return rank === null ? [] : [{ ...entry, rank }]; })
    .sort((a, b) => a.rank - b.rank || equals(a, b)).slice(0, limit);
}
