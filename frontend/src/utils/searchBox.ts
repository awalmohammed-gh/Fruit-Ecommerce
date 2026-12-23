/**
 * The search box's rules (components/navbar/SearchBox.tsx) as pure functions. Module: storefront discovery.
 * Tests: tests/search-box.test.ts.
 */
/** The server suggests from two letters or numbers (backend services/searchSuggestions.ts). */
export const MIN_LETTERS = 2, MAX_LETTERS = 60;
/** How long typing must pause before asking. */
export const PAUSE_MS = 250;

/** What to ask suggestions for, or "" while there is too little. Spaces at the ends and between words don't matter. */
export function askFor(text: string): string {
  const tidy = text.trim().replace(/\s+/g, " ").slice(0, MAX_LETTERS).trim();
  return (tidy.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= MIN_LETTERS ? tidy : "";
}

export const searchPath = (text: string) => `/search?q=${encodeURIComponent(text.trim())}`;

/** Arrow keys: from the box (-1) into the list and around, passing the box at each end. */
export function moveChoice(current: number, step: 1 | -1, count: number): number {
  if (!count) return -1;
  const next = current + step;
  return next >= count ? -1 : next < -1 ? count - 1 : next;
}

const visits = new WeakMap<object, Map<string, object>>();
/** The same object for the same paid spot for as long as the list stays open, and a new one the next time: what "once" means when it is counted. */
export function visitOf(opening: object, key: string): object {
  const seen = visits.get(opening) ?? new Map<string, object>();
  visits.set(opening, seen);
  if (!seen.has(key)) seen.set(key, {});
  return seen.get(key)!;
}

/** Product names as searches to choose from: each name once, whatever its capitals, and never the text already typed. */
export function searchesFrom(names: readonly string[], typed: string, limit: number): string[] {
  const had = new Set([typed.trim().toLowerCase()]);
  return names.filter((name) => {
    const key = name.trim().toLowerCase();
    if (had.has(key)) return false;
    had.add(key);
    return true;
  }).slice(0, limit);
}

/** A suggestion in three parts, so what the shopper hasn't typed can stand out: before, the typed text, after. */
export function aroundTyped(name: string, typed: string): [before: string, typed: string, after: string] {
  const at = typed ? name.toLowerCase().indexOf(typed.toLowerCase()) : -1;
  return at < 0 ? [name, "", ""] : [name.slice(0, at), name.slice(at, at + typed.length), name.slice(at + typed.length)];
}
