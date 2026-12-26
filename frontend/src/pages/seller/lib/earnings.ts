/**
 * Small sums and words for the seller's Earnings page. Module: pages/seller/lib. Pure functions, no requests.
 * The money itself is worked out by the server; here it is only turned into percentages, names and a spreadsheet.
 * Used by pages/seller/earnings/. Tests: frontend/tests/seller-earnings.test.ts.
 */
import type { EarningsOrder, MoneyState, SellerEarnings } from "../../../frontApisRoute/earnings";

/** How GreenFarm's and the seller's parts of the sales look as percentages. They always add up to 100. */
export function sharesOf(sales: number, commission: number) {
  const greenfarm = sales > 0 ? Math.round((commission / sales) * 1000) / 10 : 0;
  return { greenfarm, seller: Math.round((100 - greenfarm) * 10) / 10 };
}

export const STATE: Record<MoneyState, { tone: "warning" | "info" | "success" | "neutral"; label: string }> = {
  waiting: { tone: "warning", label: "On its way to GreenFarm" }, holding: { tone: "info", label: "Waiting days" },
  ready: { tone: "success", label: "Ready" }, sending: { tone: "info", label: "Being sent" }, paid: { tone: "neutral", label: "Paid to you" },
};
/** The state as text. GreenFarm tells no state until it pays sellers through the page. */
export const stateLabel = (state: MoneyState | null) => (state ? STATE[state].label : "Pending");
/** How the customer paid. */
export const methodLabel = (method: EarningsOrder["method"]) => (method === "cash" ? "Cash" : method === "mobile-money" ? "Mobile money" : "At the counter");

/** The dates a period of `days` days covers, today included, as a date field writes them. Ghana's time is UTC all year. */
export function lastDays(days: number, now = new Date()) {
  const day = (back: number) => new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10);
  return { from: day(days - 1), to: day(0) };
}

/** Which dates under the chart to write, so they never run into each other: every one, every second or every fifth. */
export const labelEvery = (columns: number) => (columns > 14 ? 5 : columns > 8 ? 2 : 1);

/** A mobile money network or bank in a few letters: "MTN MoMo" is MTN, "Telecel Cash" is TC. */
export function shortName(provider: string) {
  const [first = "", ...rest] = provider.trim().split(/\s+/);
  return first.length <= 3 ? first.toUpperCase() : [first, ...rest].slice(0, 2).map((word) => word[0]!.toUpperCase()).join("");
}

export type PayoutState = "closed" | "sending" | "requested" | "late" | "refused" | "scheduled" | "none";
/**
 * What the payout card on Home tells, the most important first: money being sent, a request, a late payment, a request
 * GreenFarm refused, a payment that comes by itself, or nothing. `pending` was asked for or is being sent, `coming`
 * is earned but not ready yet, and `last` is the newest payment the seller got.
 */
export function payoutStatus({ withdrawal, balance, payments, payouts, details }: Pick<SellerEarnings, "withdrawal" | "balance" | "payments" | "payouts" | "details">) {
  const byItself = !!balance?.payBy && !!details;
  const state: PayoutState = !withdrawal ? "closed" : withdrawal.sending ? "sending" : withdrawal.request ? "requested"
    : byItself && balance.late ? "late" : withdrawal.refused ? "refused" : byItself ? "scheduled" : "none";
  return {
    state,
    pending: payments.sending || (withdrawal?.request?.amount ?? 0),
    coming: balance ? Math.round((balance.waiting.amount + balance.holding.amount) * 100) / 100 : 0,
    last: payouts.find((payment) => payment.status === "paid") ?? null, // the server sends the newest first
  };
}

export const SHEET_HEADER = ["Order", "Paid on", "Total sales (GHS)", "GreenFarm fee (GHS)", "Net earnings (GHS)", "Customer paid by", "Payout status"];
export const sheetRows = (orders: EarningsOrder[]) => orders.map((order) => [order.number, order.at.slice(0, 10), order.sales, order.commission, order.receive, methodLabel(order.method), stateLabel(order.state)]);
