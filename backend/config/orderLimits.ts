// Limits that stop one shopper tying up the store's stock with orders nobody confirms.
// The storefront mirrors maxPerProduct (frontend/src/utils/orderLimits.ts); the API enforces all three.
export const orderLimits = {
  // Units of any one product in a single order.
  maxPerProduct: 20,
  // Checkouts a customer may have waiting for confirmation ("Order Placed") at the same time. A checkout from several
  // sellers counts once (Phase 11, services/checkout.ts checkoutsAwaitingConfirmation).
  maxAwaitingConfirmation: 3,
  // Orders still unconfirmed after this long are cancelled automatically and their stock goes back on sale.
  confirmWithinHours: 24,
} as const;
