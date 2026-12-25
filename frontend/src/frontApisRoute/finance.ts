/**
 * GreenFarm's money for platform staff (/api/admin/finance). Module: admin API.
 * Looking needs finance:read; paying sellers and refunds need finance:write; the settings and percentages are the Super
 * Admin's alone. The server checks all of it again, works out every amount and records who did what.
 * Used by the pages under pages/admin/finance.
 */
import { apiRequest } from "./client";
import { toQuery, type Pagination } from "./products";

export interface FinanceRules { taxEnabled: boolean; taxRate: number; riderShare: number; commissionStartsAt: string | null; payoutsOpen: boolean; /** Staff may have Paystack send a seller's money. */ paystackPayouts: boolean; holdDays: number }
export interface FinanceSettings extends FinanceRules {
  /** Sent back with a save, so an old page can't undo a newer change. null: never saved. */
  version: number | null;
  commissionOn: boolean; noticeDays: number; /** The first day ("YYYY-MM-DD") that still gives sellers their notice. */ earliestStart: string; updatedBy: string | null; updatedAt: string | null;
  /** `test`: the key is a test key, which moves pretend money only. */
  paystack: { ready: boolean; test: boolean };
  /** Recent changes, newest first. */
  history: (FinanceRules & { by: string; at: string })[];
}
export interface FinanceOverview {
  days: number; orders: number; collected: number; sellerGoods: number;
  ownGoods: { sold: number; refunded: number }; commission: { taken: number; returned: number };
  delivery: { fees: number; riders: number; refunded: number }; tax: { on: boolean; collected: number; refunded: number };
  /** Paid Product Boosts and Official Store adverts, by the day they were paid. */
  boosts: { products: { amount: number; count: number }; stores: { amount: number; count: number } };
  /** Outside brands' picture adverts, by the day their money arrived. */
  brandAdverts: { amount: number; count: number };
  income: number; refunds: { count: number; total: number }; paidToSellers: { amount: number; count: number };
  now: { cashWithRiders: number; mobileMoneyToCheck: { amount: number; count: number }; shortages: number;
    sellers: { waiting: number; holding: number; ready: number; corrections: number; late: number; sending: number; total: number } };
  payoutsOpen: boolean; commissionStartsAt: string | null; commissionOn: boolean;
}

/** A price range in whole pesewas: `from` is in it, `below` is not; null means it has no end. */
export interface CommissionRange { from: number; below?: number | null; rate: number }
export interface PlaceRule { rate: number | null; bands: CommissionRange[] }
/** A saved rule. Changes from before ranges existed have no `bands`. */
export interface Rule { rate: number | null; bands?: CommissionRange[]; sizes: { variant: string; rate?: number | null; bands?: CommissionRange[] | null }[] }
/** The whole rule, as it will be: ranges and sizes left out are taken away. */
export interface RuleInput extends PlaceRule { sizes?: (PlaceRule & { variant: string })[] }
/** `version` goes back with a save, so an older page can't undo a newer change. */
interface Change { version: number | null; updatedBy: string | null; updatedAt: string | null; /** Newest first. */ history: RuleChange[] }
export interface RuleChange extends Rule { from?: string; reason?: string; by: string; at: string }
/** `next`: an increase sellers were told about, with the day it starts. */
export interface Rate extends Change, PlaceRule { next: (Rule & { from: string }) | null }
export interface CategoryRate extends Rate { name: string; slug: string; isActive: boolean }
export interface Rates { /** Products with their own rule, and sizes with theirs. */ own: { products: number; sizes: number }; normal: Rate; categories: CategoryRate[]; max: number; startsAt: string | null; on: boolean; /** The day an increase saved now would start; null when it needs no notice. */ raisesFrom: string | null }
export type RateSource = "size" | "product" | "category" | "normal" | "none";
export interface ProductRate extends Rate {
  _id: string; name: string; image: string; category: string; seller: string;
  sizes: { _id: string; label: string; price: number; own: number | null; bands: CommissionRange[]; now: FoundRate }[];
}
/** One change of any rule, with the rule before it. `cut`: what was there before isn't kept any more. */
export interface RuleLogEntry { key: string; scope: "normal" | "category" | "product"; name: string | null; sizes: { _id: string; label: string }[]; entry: RuleChange; before: Rule | null; cut: boolean }
/** A percentage and the place it comes from; `band` when one of its price ranges decided it. */
export interface FoundRate { rate: number; from: RateSource; band?: CommissionRange }
type Charged = FoundRate & { commission: number; receive: number };
/** What a real product would be charged, worked out by the server as checkout does. */
export interface RateTest {
  name: string; size: string; price: number; quantity: number; total: number; on: boolean; startsAt: string | null; now: Charged;
  steps: { from: RateSource; says: { rate: number; band?: CommissionRange } | null }[]; later: (Charged & { starts: string })[];
}

interface Part { orders: number; amount: number }
/** payBy: the last moment the agreement allows for sending what is ready. */
export interface SellerBalance { waiting: Part; holding: Part; ready: Part; corrections: number; available: number; payBy: string | null; late: boolean }
export interface AgreementProgress { sellers: number; accepted: number; /** At most 50 that haven't accepted. */ waiting: { _id: string; name: string; /** Reminded in the last 24 hours. */ asked: boolean }[] }
export interface SellerRow { _id: string; name: string; slug: string; status: string; balance: SellerBalance; sending: number; hasDetails: boolean; /** When they asked for their money; null: they haven't. */ askedAt: string | null }
export interface Payout {
  _id: string; amount: number; status: "sending" | "paid" | "cancelled"; to: { method: string; provider: string; number: string; name: string; branch?: string };
  orders: { order: string; number: string; sales: number; commission: number; amount: number }[]; corrections: { note: string; amount: number }[];
  /** Who sends it. needsCode: Paystack waits for the code it sent to the business's phone. */
  via: "hand" | "paystack"; needsCode: boolean;
  reference: string; cancelReason: string; startedBy: string; createdAt: string; finishedBy: string | null; finishedAt: string | null;
  /** Started by a staff member: waits for the Super Admin or another finance administrator, then who approved it. */
  waitsForApproval: boolean; approvedBy: string | null; approvedAt: string | null;
  seller?: { _id: string; name: string } | null;
}
export interface UnpaidOrder { _id: string; number: string; paidAt: string; subtotal: number; part: number; net: number; state: "waiting" | "holding" | "ready" }
export interface SellerMoney {
  seller: { _id: string; name: string; slug: string; status: string }; balance: SellerBalance; payoutsOpen: boolean; holdDays: number;
  next: { orders: UnpaidOrder[]; corrections: { _id: string; kind: string; amount: number; note: string; createdAt: string; by: string }[]; amount: number; more: boolean };
  later: UnpaidOrder[];
  details: { method: string; provider: string; number: string; name: string; branch: string; changedAt: string; changedRecently: boolean } | null;
  /** Null while sending through Paystack is off. whyNot: why this seller can't be paid that way now. */
  paystack: { whyNot: string | null; test: boolean } | null;
  /** The seller's withdrawal request that isn't paid or refused yet. */
  request: { amount: number; at: string } | null;
  payouts: Payout[];
}

export interface RefundLine { line: number; name: string; unit: string; price: number; quantity: number; left: number }
export interface RefundableOrder {
  order: { _id: string; number: string; customer: string; paidAt: string | null; total: number; seller: string | null; tax: number; deliveryFee: number; deliveryRefunded: boolean; refunded: number; method: "cash" | "mobile-money" };
  lines: RefundLine[]; past: { _id: string; total: number; reason: string; createdAt: string; by: string }[]; problem: string | null;
}
export interface RefundChoice { order: string; items: { line: number; quantity: number }[]; deliveryFee: boolean; paidBy: "seller" | "greenfarm" }
export interface RefundSums { goods: number; tax: number; deliveryFee: number; total: number; commission: number }
export interface Refund extends RefundSums {
  _id: string; number: string; items: { name: string; quantity: number }[]; paidBy: "seller" | "greenfarm"; method: "cash" | "mobile-money"; reference?: string; reason: string; by: string; createdAt: string;
  /** A staff member's refund charged to the seller: waits for a second person, who approves it or lets GreenFarm pay. */
  sellerCharge?: { amount: number; state: "waiting" | "approved" | "declined"; by?: string; at?: string };
}

const send = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
const id = encodeURIComponent;
const base = "/admin/finance";

/** Where GreenFarm's money comes from (services/income.ts), in the order the Revenue page shows them. */
export const INCOME_SOURCES = ["own-goods", "commission", "delivery", "product-boosts", "store-adverts", "brand-adverts"] as const;
export type IncomeSource = typeof INCOME_SOURCES[number];
export type IncomeUnit = "day" | "week" | "month";
/** Every source of GreenFarm's money over a period (GET /admin/finance/income). */
export interface Income {
  days: number; since: string; until: string; unit: IncomeUnit;
  sources: { key: IncomeSource; amount: number; count: number }[];
  /** The chart's columns, oldest first; the first starts on the period's first day, so they add up to the totals. */
  buckets: { start: string; end: string; values: Record<IncomeSource, number>; /** GreenFarm's part of the refunds given in it. */ refunds: number; received: number; sellers: number; tax: number }[];
  income: { gross: number; refunds: number; net: number };
  /** Everything received and who it belongs to: greenfarm + sellers + riders + tax = total. fromEarnings: boosts sellers paid with money already counted, so it is in GreenFarm's part and off the sellers', not in boosts. settled: what GreenFarm has; riders still hold the rest, or the office hasn't confirmed it. */
  received: { customers: number; orders: number; boosts: number; fromEarnings: number; brands: number; total: number; settled: number; greenfarm: number; sellers: number; riders: number; tax: number };
  refunds: { count: number; total: number; greenfarm: number; tax: number };
  /** The same length of time just before, to compare with. income is after refunds. */
  previous: { income: number; received: number; sellers: number; tax: number };
  /** All GreenFarm owes sellers now, whatever the period. */
  owedToSellers: number;
}
export type PaymentStatus = "paid" | "part-refunded" | "refunded";
export type Settlement = "settled" | "with-rider" | "to-check" | "not-found";
/** refunded: some or all was given back; waiting: GreenFarm doesn't have the money yet. */
export type PaymentFilter = "paid" | "refunded" | "settled" | "waiting";
/** One payment behind the income. An order can bring two: its goods, and its delivery fee. order: its number, for a payment from an order. refunded: what the customer got back of it. */
export interface IncomePayment {
  _id: string; source: IncomeSource; at: string; reference: string; order: string | null; from: string; detail: string;
  amount: number; paidBy: string | null; status: PaymentStatus; refunded: number; settlement: Settlement;
}
export interface IncomePaymentQuery { days: number; source?: IncomeSource | ""; filter?: PaymentFilter | ""; q?: string; page?: number; limit?: number }
type IncomePayments = { payments: IncomePayment[]; pagination: Pagination };
const incomePayments = (query: IncomePaymentQuery) => apiRequest<IncomePayments>(`${base}/income/payments${toQuery({ ...query })}`);

export const financeApi = {
  overview: (days: number) => apiRequest<FinanceOverview>(`${base}/overview${toQuery({ days })}`),
  income: (days: number, by?: IncomeUnit) => apiRequest<Income>(`${base}/income${toQuery({ days, by })}`),
  incomePayments,
  /** Every payment that matches, for the export: 500 at a time. */
  allIncomePayments: async (query: IncomePaymentQuery) => {
    const all: IncomePayment[] = [];
    for (let page = 1; ; page += 1) {
      const { payments, pagination } = await incomePayments({ ...query, page, limit: 500 });
      all.push(...payments);
      if (page >= pagination.totalPages) return all;
    }
  },
  settings: () => apiRequest<{ settings: FinanceSettings }>(`${base}/settings`),
  saveSettings: (input: FinanceRules & { version: number | null }) => apiRequest<{ message: string; settings: FinanceSettings }>(`${base}/settings`, send("PUT", input)),
  agreements: () => apiRequest<AgreementProgress>(`${base}/agreements`),
  /** Reminds one seller, or without one every seller who hasn't accepted. */
  remindAgreements: (seller?: string) => apiRequest<{ message: string }>(`${base}/agreements/remind`, send("POST", { seller })),
  rates: () => apiRequest<Rates>(`${base}/rates`),
  products: (query: { search?: string; own?: "products" | "sizes"; page?: number }) =>
    apiRequest<{ products: ProductRate[]; pagination: Pagination }>(`${base}/rates/products${toQuery(query)}`),
  testRate: (query: { product: string; size: string; price: string; quantity: string }) => apiRequest<RateTest>(`${base}/rates/test${toQuery(query)}`),
  rateHistory: (page: number) => apiRequest<{ changes: RuleLogEntry[]; pagination: Pagination }>(`${base}/rates/history${toQuery({ page })}`),
  /** `path`: "normal", "category/<slug>" or "product/<id>". */
  saveRate: (path: string, input: RuleInput & { version: number | null; reason: string }) => apiRequest<{ message: string }>(`${base}/rates/${path}`, send("PUT", input)),
  sellers: () => apiRequest<{ sellers: SellerRow[]; payoutsOpen: boolean; holdDays: number; paymentDays: number }>(`${base}/sellers`),
  seller: (seller: string) => apiRequest<SellerMoney>(`${base}/sellers/${id(seller)}`),
  pay: (seller: string, input: { expected: number; detailsAt: string; via: Payout["via"] }) => apiRequest<{ message: string; payout: Payout }>(`${base}/sellers/${id(seller)}/payouts`, send("POST", input)),
  markPaid: (payout: string, reference: string) => apiRequest<{ message: string }>(`${base}/payouts/${id(payout)}/paid`, send("POST", { reference })),
  /** Asks Paystack what happened to a payment it is sending. */
  checkPayout: (payout: string) => apiRequest<{ message: string; payout: Payout }>(`${base}/payouts/${id(payout)}/check`, send("POST", {})),
  confirmPayout: (payout: string, code: string) => apiRequest<{ message: string; payout: Payout }>(`${base}/payouts/${id(payout)}/code`, send("POST", { code })),
  approvePayout: (payout: string) => apiRequest<{ message: string; payout: Payout }>(`${base}/payouts/${id(payout)}/approve`, send("POST", {})),
  decideSellerCharge: (refund: string, decision: "approve" | "decline") => apiRequest<{ message: string }>(`${base}/refunds/${id(refund)}/charge/${decision}`, send("POST", {})),
  cancelPayout: (payout: string, reason: string) => apiRequest<{ message: string }>(`${base}/payouts/${id(payout)}/cancel`, send("POST", { reason })),
  /** corrections: what they came to on screen, so the same one sent again is refused. */
  correct: (seller: string, input: { amount: number; reason: string; corrections: number }) => apiRequest<{ message: string }>(`${base}/sellers/${id(seller)}/corrections`, send("POST", input)),
  refuseWithdrawal: (seller: string, reason: string) => apiRequest<{ message: string }>(`${base}/sellers/${id(seller)}/withdrawal/refuse`, send("POST", { reason })),
  payouts: (page: number) => apiRequest<{ payouts: Payout[]; pagination: Pagination }>(`${base}/payouts${toQuery({ page })}`),
  refunds: (page: number) => apiRequest<{ refunds: Refund[]; waiting: Refund[]; pagination: Pagination }>(`${base}/refunds${toQuery({ page })}`),
  refundable: (number: string) => apiRequest<RefundableOrder>(`${base}/refunds/order/${id(number)}`),
  refundSums: (input: RefundChoice) => apiRequest<{ sums: RefundSums }>(`${base}/refunds/sums`, send("POST", input)),
  /** refunded: what the order had given back on screen, so the same refund sent again is refused. */
  refund: (input: RefundChoice & { method: "cash" | "mobile-money"; reference: string; reason: string; expected: number; refunded: number }) => apiRequest<{ message: string }>(`${base}/refunds`, send("POST", input)),
};
