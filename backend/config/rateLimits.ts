// How often the endpoints that cost a transaction, an upload or other people's attention may be called.
// Sign-in endpoints use authLimit (app.ts) instead. createApp({ requestLimits }) overrides these, e.g. in tests.
const MINUTE = 60_000;

export interface RequestLimit { max: number; windowMs: number }

export const requestLimits = {
  // Per IP address. Public, so generous: many shoppers can share one address behind a mobile carrier.
  quote: { max: 300, windowMs: 15 * MINUTE },
  search: { max: 600, windowMs: 15 * MINUTE },
  // Per signed-in customer.
  placeOrder: { max: 20, windowMs: 60 * MINUTE },
  cancelOrder: { max: 20, windowMs: 60 * MINUTE },
  avatar: { max: 10, windowMs: 60 * MINUTE },
  review: { max: 20, windowMs: 60 * MINUTE },
  cart: { max: 300, windowMs: 15 * MINUTE },
  // Per delivery partner. The partner app sends one every 15 seconds for each order carried (4 a minute each),
  // so this leaves room for several orders at once.
  location: { max: 40, windowMs: MINUTE },
  // Per admin.
  adminUpload: { max: 100, windowMs: 60 * MINUTE },
  broadcast: { max: 20, windowMs: 60 * MINUTE },
} satisfies Record<string, RequestLimit>;

export type RequestLimits = typeof requestLimits;
