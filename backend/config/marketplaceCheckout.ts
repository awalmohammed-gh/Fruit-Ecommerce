/**
 * Marketplace checkout switch (Phase 11).
 *
 * Purpose: decides whether customers can buy independent sellers' listings online. When it is off (the default),
 * the cart, quotes and checkout accept GreenFarm's own catalogue only, exactly as before Phase 11, and independent
 * listings stay "Online checkout unavailable". When it is on, any public listing from a seller that is open for
 * orders can be bought, and one checkout places one order per seller under a single CustomerOrder receipt.
 * Every checkout, on or off, creates that receipt, so there is one code path.
 *
 * Module: configuration. Set from AppConfig.marketplaceCheckout (MARKETPLACE_CHECKOUT=on) by createApp, the same
 * way order emails get their settings, because the public catalogue and the checkout service run without a request
 * config to hand.
 * Interactions: services/publicCatalogue.ts (checkoutAvailable), services/checkout.ts (grouping by seller) and
 * controllers/cartController.ts (which listings can be added).
 * Security: the switch only widens which sellers can be bought from. Ownership, availability, prices and stock are
 * still read from the database for every request; nothing the client sends decides them.
 */
let enabled = false;

/** Called by createApp with AppConfig.marketplaceCheckout. Tests that create several apps get the last value. */
export function useMarketplaceCheckout(on: boolean) { enabled = on; }

/** Whether independent sellers' listings can be bought online right now. */
export const marketplaceCheckout = () => enabled;
