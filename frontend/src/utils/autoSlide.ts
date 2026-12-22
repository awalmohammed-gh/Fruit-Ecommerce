/**
 * Where a sideways row that moves by itself goes next (hooks/useAutoSlide.ts). Pure, no React.
 * It moves one item at a time and turns round at each end, so it never jumps back across the whole row.
 */
export type Direction = 1 | -1;

/**
 * @param stops each item's scroll position, from left to right.
 * @param left where the row is now (anywhere: the shopper may have swiped it between two items).
 * @param end the furthest the row can scroll.
 */
export function nextStop(stops: number[], left: number, end: number, direction: Direction): { left: number; direction: Direction } {
  const near = 4; // A few pixels off counts as there: browsers round scroll positions.
  const heading: Direction = left >= end - near ? -1 : left <= near ? 1 : direction;
  const target = heading === 1 ? stops.find((stop) => stop > left + near) ?? end : stops.findLast((stop) => stop < left - near) ?? 0;
  return { left: Math.min(Math.max(target, 0), end), direction: heading };
}
