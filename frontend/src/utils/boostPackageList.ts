/**
 * Changes to a list of boost packages, on the Super Admin's Boosts page. Module: promotions; pure functions, used by
 * pages/admin/boosts/BoostPackages.tsx (tests/boost-packages.test.ts). The server checks the whole list again.
 */
import type { PackageInput } from "../frontApisRoute/boosts";

/** Moves one package up (-1) or down (1). The saved order is the order sellers see. */
export function movePackage<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** Puts an edited package back in its place, or a new one (index null) at the end. A recommended one takes the badge from the others. */
export function putPackage(list: PackageInput[], index: number | null, pack: PackageInput): PackageInput[] {
  const others = pack.recommended ? list.map((entry) => ({ ...entry, recommended: false })) : list;
  return index === null ? [...others, pack] : others.map((entry, at) => (at === index ? pack : entry));
}

/** What is wrong with a package being typed, or "" when it can be saved. */
export function packageProblem({ name, days, price, places }: { name: string; days: string; price: string; places: readonly string[] }): string {
  if (!name.trim()) return "Give the package a name.";
  const length = Number(days), amount = Number(price);
  if (!days.trim() || !Number.isInteger(length) || length < 1 || length > 60) return "Days must be a whole number from 1 to 60.";
  if (!price.trim() || !Number.isFinite(amount) || amount < 1 || amount > 100_000 || Math.round(amount * 100) / 100 !== amount) return "The price must be from GH₵1 to GH₵100,000, with at most two decimal places.";
  if (!places.length) return "Choose at least one place where it is shown.";
  return "";
}
