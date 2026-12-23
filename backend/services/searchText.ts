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

/** The most letters that may be wrong in a word of this length: none in a short one, where "yam" would find "jam". */
const slipsAllowed = (length: number) => (length < 4 ? 0 : length < 7 ? 1 : 2);
/** Letters that are easily swapped become one, and a double letter a single one: "phone" and "fone" are both "fone". */
const sound = (word: string) => word.replace(/ph/g, 'f').replace(/[ckq]/g, 'k').replace(/z/g, 's').replace(/y/g, 'i').replace(/(.)\1+/gu, '$1');

/** How many letters must be changed, added or left out to turn `typed` into the start of `word` (edit distance). */
function slips(typed: string, word: string): number {
  // row[i]: the changes needed for the letters typed so far to become the first i letters of the word.
  let row = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (const letter of typed) {
    const next = [row[0]! + 1];
    for (let i = 1; i <= word.length; i += 1) next.push(Math.min(row[i]! + 1, next[i - 1]! + 1, row[i - 1]! + (word[i - 1] === letter ? 0 : 1)));
    row = next;
  }
  return Math.min(...row);
}

/** 4 when each word typed sounds like a word of the name (both already plain): "tomatto", "kasava" for "cassava"; null when not. */
export function soundsLike(name: string, query: string): 4 | null {
  const words = name.split(' ');
  const heard = (part: string) => {
    const typed = sound(part);
    return words.some((word) => word.startsWith(part) || (typed.length > 2 && sound(word)[0] === typed[0] && slips(typed, sound(word)) <= slipsAllowed(typed.length)));
  };
  return query && query.split(' ').every(heard) ? 4 : null;
}

const byName = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
/** The entries that match, best first. equals: the order of equally good ones (by name; `() => 0` keeps the order given).
 * match: how well a name matches, `fit` or `soundsLike`. */
export function best<T extends { key: string }>(entries: readonly T[], query: string, limit: number, equals: (a: T, b: T) => number = byName, match: (name: string, query: string) => number | null = fit): (T & { rank: number })[] {
  return entries.flatMap((entry) => { const rank = match(entry.key, query); return rank === null ? [] : [{ ...entry, rank }]; })
    .sort((a, b) => a.rank - b.rank || equals(a, b)).slice(0, limit);
}
