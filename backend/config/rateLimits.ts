// How often the endpoints that cost a transaction, an upload or other people's attention may be called.
// Sign-in endpoints use authLimit (app.ts) instead. createApp({ requestLimits }) overrides these, e.g. in tests.
const MINUTE = 60_000;

export interface RequestLimit { max: number; windowMs: number }

export const requestLimits = {
  // Per IP address. Public, so generous: many shoppers can share one address behind a mobile carrier.
  quote: { max: 300, windowMs: 15 * MINUTE },
  search: { max: 600, windowMs: 15 * MINUTE },
  // The search box's suggestions: one after each pause in typing, so several for one search.
  suggestions: { max: 2400, windowMs: 15 * MINUTE },
  // A business asking to advertise (public form): each one is kept and tells the admin. A refused
  // picture or a changed price counts too, so there is room for a few tries.
  brandEnquiry: { max: 10, windowMs: 60 * MINUTE },
  // The prices and full days that form shows.
  brandOptions: { max: 300, windowMs: 15 * MINUTE },
  // A brand's private payment page: opening it, asking whether the money has come, paying and renewing.
  brandPay: { max: 120, windowMs: 15 * MINUTE },
  // A brand's private results page, opened and refreshed.
  brandResults: { max: 120, windowMs: 15 * MINUTE },
  // A paid advert seen or clicked in the store: up to a few for each page opened.
  brandCount: { max: 600, windowMs: 15 * MINUTE },
  // Paid boosts seen or opened: a few for each page opened, several boosts in one.
  boostCount: { max: 600, windowMs: 15 * MINUTE },
  // Promotion campaigns seen or opened: one or two for each page.
  campaignCount: { max: 600, windowMs: 15 * MINUTE },
  // Per signed-in customer.
  placeOrder: { max: 20, windowMs: 60 * MINUTE },
  cancelOrder: { max: 20, windowMs: 60 * MINUTE },
  // Choosing to send their own rider, changing that rider, or going back to delivery: each tells the admin.
  orderPickup: { max: 20, windowMs: 60 * MINUTE },
  avatar: { max: 10, windowMs: 60 * MINUTE },
  review: { max: 20, windowMs: 60 * MINUTE },
  // Reporting a seller's listing (Phase 10). Each report can alert the admin, so fewer than reviews.
  listingReport: { max: 10, windowMs: 60 * MINUTE },
  cart: { max: 300, windowMs: 15 * MINUTE },
  // Per delivery partner. The partner app sends one every 15 seconds for each order carried (4 a minute each),
  // so this leaves room for several orders at once.
  location: { max: 40, windowMs: MINUTE },
  // Password reset, per IP address: asking for a link, and checking or using one. Reset links hold 256 random
  // bits, so the token limit is about stopping noise, not guessing.
  passwordResetRequest: { max: 10, windowMs: 15 * MINUTE },
  passwordResetToken: { max: 30, windowMs: 15 * MINUTE },
  // Reset emails to one address, however many devices ask for them, so nobody can flood an inbox. Requests over
  // the limit get the same answer as any other, and no email.
  passwordResetEmail: { max: 3, windowMs: 60 * MINUTE },
  // Sign-up codes: emails to one address (on top of the minute's wait between them), and asking for a new code
  // per IP address. Checking a code uses the sign-in budget (authLimit) and each code allows only 5 wrong tries.
  signUpEmail: { max: 5, windowMs: 60 * MINUTE },
  signUpResend: { max: 10, windowMs: 15 * MINUTE },
  // Per admin.
  adminUpload: { max: 100, windowMs: 60 * MINUTE },
  // Per signed-in seller account, across every business they work for: product photos, logo and cover.
  vendorUpload: { max: 40, windowMs: 60 * MINUTE },
  broadcast: { max: 20, windowMs: 60 * MINUTE },
  // Phase 17: everyday changes that had no budget of their own, per signed-in account. Generous for people, but a
  // script on a stolen sign-in can't churn records without limit. accountChange: a customer's addresses, profile,
  // preferences and photo removal, and an admin's own profile and preferences.
  accountChange: { max: 120, windowMs: 15 * MINUTE },
  // Marking notifications read or dismissing them, in any account's bell (the bell can send one per click).
  notificationChange: { max: 300, windowMs: 15 * MINUTE },
  // Push notifications on one account's devices: turning them on or off and choosing categories (each tap sends one).
  pushChange: { max: 60, windowMs: 15 * MINUTE },
  // A test notification to one's own device: each one is a message through the browser's push service.
  pushTest: { max: 10, windowMs: 15 * MINUTE },
  // A delivery partner's own profile and each step of a delivery (accept, picked up, on the way, decline, fail).
  deliveryChange: { max: 120, windowMs: 15 * MINUTE },
  // Mobile money at the door: the rider's request, code, check and cancel, and the customer's check. Each asks Paystack once.
  momo: { max: 30, windowMs: 15 * MINUTE },
  // Phase 18: per seller business, whoever on its team makes the request, so one seller can't take more than its
  // share of the shared database, image processing and upload scanning by adding staff accounts. Each team member
  // keeps their own budget as well (vendor-write, 120 a minute; vendorUpload above). Sized for about ten people
  // working at full speed at once. vendorWrites: listing, order, team, settings and notification changes.
  vendorWrites: { max: 300, windowMs: MINUTE },
  vendorUploads: { max: 150, windowMs: 60 * MINUTE },
  // The workspace pages that summarise many records: overview, analytics and listing totals.
  vendorReports: { max: 120, windowMs: MINUTE },
} satisfies Record<string, RequestLimit>;

export type RequestLimits = typeof requestLimits;
