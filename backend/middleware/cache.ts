import type { Response } from 'express';

/**
 * Marks a successful response as public data that is the same for every visitor (no cookies involved), so the
 * hosting CDN may keep one shared copy instead of every visit running the function and querying MongoDB.
 *
 * Browsers still check back on every load (max-age=0) and get a cheap 304 when nothing changed. The CDN serves its
 * copy for `seconds`, then keeps serving it while it fetches a fresh one in the background, so an admin change
 * reaches shoppers within about `seconds`. Call it just before sending a 200: errors are never marked cacheable.
 * Never use it for anything that depends on who is signed in (cart, orders, account, admin data).
 */
export function sharedCache(res: Response, seconds: number, staleSeconds = 86400) {
  res.set('Cache-Control', 'public, max-age=0, must-revalidate');
  res.set('CDN-Cache-Control', `public, max-age=${seconds}, stale-while-revalidate=${staleSeconds}`);
}

/**
 * For the shop's public lists and menus (product lists, categories, product types, deals totals, the sellers
 * directory, and the search-engine details of those pages). The CDN answers them for 60 seconds, then for at most 2
 * more minutes while it fetches a fresh copy, so a list is never more than about 3 minutes old. That keeps category
 * clicks quick and saves the database, while a removed product or suspended seller leaves the lists within minutes.
 * Single product pages, seller pages and searches are never cached: they change at once, and the basket and checkout
 * always check prices and stock live.
 */
export function catalogueCache(res: Response) {
  sharedCache(res, 60, 120);
}
