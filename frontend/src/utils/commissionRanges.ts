/**
 * Price ranges for GreenFarm's percentage, on screen. Module: utils. Pure functions, prices in whole pesewas.
 * The server decides what an order carries (backend/services/commission.ts); these follow the same rules, so the Super
 * Admin sees what a rule means before saving it: which prices it leaves out, where a seller would earn less by charging
 * more, and whether it costs sellers more than today. Sellers see the same while they type a price (sellerCommission.ts).
 */
import type { CommissionRange, FoundRate, RateSource } from "../frontApisRoute/finance";
import { readPercent, split } from "./commission.ts";

export const MAX_RANGES = 10;

/** One place a percentage can be set: its ranges, and its one percentage for every other price (null: none). */
export interface RatePlace { from: Exclude<RateSource, "none">; rate: number | null; bands: CommissionRange[] }

/** The percentage for a price: the first place that has a range holding it, or one percentage. The server's rateFor. */
export function rateAt(places: RatePlace[], price: number): FoundRate {
  for (const { from, rate, bands } of places) {
    const band = bands.find((entry) => entry.from <= price && (entry.below == null || price < entry.below));
    if (band) return { rate: band.rate, from, band };
    if (rate !== null) return { rate, from };
  }
  return { rate: 0, from: "none" };
}

/** The prices where a percentage can change, lowest first. Between two of them it stays the same. */
const edgesOf = (places: RatePlace[]) =>
  [...new Set([0, ...places.flatMap((place) => place.bands.flatMap((band) => (band.below == null ? [band.from] : [band.from, band.below])))])].sort((a, b) => a - b);

/** Whether a change takes more from the seller at any price, so it waits for the notice they were promised. */
export const costsMore = (before: RatePlace[], after: RatePlace[]) =>
  edgesOf([...before, ...after]).some((price) => rateAt(after, price).rate > rateAt(before, price).rate);

/** The prices no range holds, lowest first. Nothing when there are no ranges at all. */
export function gapsIn(bands: CommissionRange[]): Omit<CommissionRange, "rate">[] {
  if (!bands.length) return [];
  const gaps: Omit<CommissionRange, "rate">[] = [];
  let next: number | null = 0;
  for (const { from, below } of bands) {
    if (next !== null && from > next) gaps.push({ from: next, below: from });
    next = below ?? null;
  }
  if (next !== null) gaps.push({ from: next, below: null });
  return gaps;
}

/** What counts for the prices the first place has no range for, split wherever a more general place changes the answer. */
export function outsideRanges(places: RatePlace[]) {
  const edges = edgesOf(places), parts: (Omit<CommissionRange, "rate"> & { found: FoundRate })[] = [];
  for (const { from, below } of gapsIn(places[0]!.bands)) {
    const starts = edges.filter((edge) => edge >= from && (below == null || edge < below));
    starts.forEach((start, index) => {
      const found = rateAt(places, start), last = parts.at(-1), end = starts[index + 1] ?? below ?? null;
      if (last?.below === start && last.found.rate === found.rate && last.found.from === found.from) last.below = end;
      else parts.push({ from: start, below: end, found });
    });
  }
  return parts;
}

/** All prices from 0 up, cut where the percentage changes: what a seller has to know to choose a price. */
export function stepsIn(places: RatePlace[]) {
  const steps: CommissionRange[] = [];
  edgesOf(places).forEach((from, index, edges) => {
    const { rate } = rateAt(places, from), below = edges[index + 1] ?? null, last = steps.at(-1);
    if (last?.rate === rate) last.below = below;
    else steps.push({ from, below, rate });
  });
  return steps;
}

const receives = (price: number, rate: number) => Math.round(split(price / 100, rate).receive * 100);
/** The lowest price from `price` up that pays the seller `amount`, or null when a dearer range starts before it. */
function enoughFrom(places: RatePlace[], price: number, amount: number) {
  const { rate } = rateAt(places, price);
  let enough = Math.max(price, Math.floor(amount / (1 - rate / 100)) - 1);
  while (receives(enough, rate) < amount) enough += 1;
  return rateAt(places, enough).rate === rate ? enough : null;
}
/** A price where the seller gets less than one pesewa below it. `enough`: the next price that pays them as much again. */
export interface Drop { at: number; before: number; after: number; enough: number | null }
export function dropsIn(places: RatePlace[]): Drop[] {
  return edgesOf(places).filter((price) => price > 0).flatMap((at) => {
    const before = receives(at - 1, rateAt(places, at - 1).rate), after = receives(at, rateAt(places, at).rate);
    return after < before ? [{ at, before, after, enough: enoughFrom(places, at, before) }] : [];
  });
}
/** The lower price that pays the seller most, when it pays more than `price`; else null. `enough`: the next higher price that pays as much. */
export function betterBelow(places: RatePlace[], price: number) {
  const best = edgesOf(places).filter((edge) => edge > 0 && edge <= price).map((edge) => ({ price: edge - 1, receive: receives(edge - 1, rateAt(places, edge - 1).rate) }))
    .reduce<{ price: number; receive: number } | null>((most, entry) => (most && most.receive >= entry.receive ? most : entry), null);
  return best && best.receive > receives(price, rateAt(places, price).rate) ? { ...best, enough: enoughFrom(places, price, best.receive) } : null;
}

/** "49.99" as 4999 pesewas, or null when it isn't a price with at most two decimals. */
export function readCedis(text: string) {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) && value >= 0 && value <= 1_000_000 && Math.round(value * 100) / 100 === value ? Math.round(value * 100) : null;
}

/** A range as it is typed. An empty `below` means "and above". */
export interface RangeRow { id: number; from: string; below: string; rate: string }
/** The typed ranges, lowest first; `problems` says what is wrong by row, in words. Save only when it is empty. */
export function readRanges(rows: RangeRow[], max: number) {
  const problems = new Map<number, string>();
  const read = rows.flatMap((row) => {
    const from = readCedis(row.from), below = row.below.trim() ? readCedis(row.below) : null, rate = readPercent(row.rate, max);
    if (from === null) problems.set(row.id, "Enter the price this range starts at.");
    else if (row.below.trim() && below === null) problems.set(row.id, "Enter a price, or leave the end empty for no end.");
    else if (below !== null && below <= from) problems.set(row.id, "The end must be higher than the start.");
    else if (rate === null) problems.set(row.id, `Enter a percentage from 0 to ${max}, with up to two decimals.`);
    else return [{ id: row.id, from, below, rate }];
    return [];
  }).sort((a, b) => a.from - b.from);
  read.forEach((band, index) => {
    const before = read[index - 1];
    if (before && (before.below === null || band.from < before.below)) problems.set(band.id, "This overlaps the range before it.");
  });
  return { bands: read.map(({ from, below, rate }): CommissionRange => ({ from, below, rate })), problems };
}
