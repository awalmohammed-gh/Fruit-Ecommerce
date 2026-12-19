/**
 * How deep a public, numbered list may page (Phase 18).
 *
 * Numbered pages are read with skip: page 500 of 12 makes MongoDB walk past 5,988 index entries before it returns
 * one result, so the cost of a request grows with the page number, and every page number is a different address the
 * CDN can't answer from its copy. Anyone can call the public lists, so their depth is capped: past MAX_PAGE_OFFSET
 * results the answer is a 400 asking for a narrower search instead of an ever more expensive scan. No real visitor
 * pages that far (it is 834 pages of 12); filters and search exist for that.
 *
 * Signed-in lists (seller orders and activity, the admin queues) are either cursor-based or used by a few staff
 * and keep their own rules. If a public list ever needs to go deeper, switch it to a cursor (?before=<last id>)
 * as the seller order history does (controllers/vendorController.ts).
 */
import { HttpError } from './errors.js';

export const MAX_PAGE_OFFSET = 10_000;

/** The number of results before `page`, or a 400 when that is past MAX_PAGE_OFFSET. */
export function pageOffset(page: number, limit: number) {
  const offset = (page - 1) * limit;
  if (offset > MAX_PAGE_OFFSET)
    throw new HttpError(400, 'That page is too far into the results. Narrow the search with a category or filter to see more.');
  return offset;
}
