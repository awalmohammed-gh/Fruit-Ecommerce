/**
 * Payment at the door: words and checks shared by the rider's dialog, the customer's order pages and the admin.
 * Module: utils. No requests. The server checks everything again (backend/services/riderPayments.ts).
 */
export type PaymentWay = "cash" | "mobile-money";
/** GreenFarm's own mobile money account, from the server. Null or missing: riders take cash only. */
export interface MobileMoney { network: string; number: string; name: string }
/** What completes a delivery besides the customer's code. */
export interface DoorPayment { method: PaymentWay; reference?: string }

/** "cash" or "cash or mobile money", for sentences such as "Pay the rider in cash". */
export const payIn = (mobileMoney: boolean) => (mobileMoney ? "in cash or by mobile money" : "in cash");

/**
 * How an order was paid, or that it is paid on delivery. Orders from before payments were recorded only say "Paid". To
 * the customer, mobile money GreenFarm is still checking isn't "Paid" yet (only they get payment.state).
 */
export function paymentText(order: { isPaid: boolean; payment?: { method: PaymentWay; state?: string } | null }) {
  if (!order.isPaid) return "Pay on delivery";
  if (order.payment?.state === "checking") return "Mobile money, being checked";
  return order.payment ? (order.payment.method === "cash" ? "Paid in cash" : "Paid by mobile money") : "Paid";
}

/** Paid on the customer's order page and confirmed by Paystack: the rider takes no cash. */
export const paidOnline = (order: { isPaid: boolean; payment?: { provider?: string } | null } | null | undefined) =>
  !!order?.isPaid && order.payment?.provider === "paystack";
/** The rider is at the door and the money isn't in yet: the rider's pages then refresh every few seconds. */
export const awaitingPayment = (delivery: { status: string; order: { isPaid: boolean; arrivedAt?: string | null } | null }) =>
  delivery.status === "On The Way" && !!delivery.order?.arrivedAt && !delivery.order.isPaid;
/** The customer's view: the rider has said they are at the door and the order isn't paid, so it can be paid now. */
export const riderAtDoor = (order: { isPaid: boolean; status: string; fulfilment?: string; riderArrivedAt?: string | null }) =>
  !order.isPaid && order.status === "Out for Delivery" && order.fulfilment !== "pickup" && !!order.riderArrivedAt;
/** Brings the order page's pay card into view and onto its first button (from the Payment box, or when the rider arrives). */
export function showPayCard() {
  const card = document.getElementById("momo-pay");
  if (!card) return;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  card.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus({ preventScroll: true });
}
/** Only Paystack's own secure page is opened for a payment. */
export const isPaymentPage = (url: string) => {
  try { return new URL(url).protocol === "https:"; } catch { return false; }
};

/** The transaction ID the way the server stores it: capitals, no spaces. */
export const cleanReference = (text: string) => text.replace(/\s+/g, "").toUpperCase();
/** Whether a transaction ID looks like one: 6 to 40 letters, digits, dots or dashes, with a digit. */
export const isReference = (text: string) => {
  const reference = cleanReference(text);
  return /^[A-Z0-9.-]{6,40}$/.test(reference) && /\d/.test(reference);
};

/** What stops a hand-in from being saved, or "" when it can be. `counted` is the text typed in the box. */
export function handInProblem(counted: string, expected: number, reason: string) {
  const value = Number(counted);
  if (!counted.trim()) return "Enter the cash you counted";
  if (!Number.isFinite(value) || value < 0 || Math.round(value * 100) / 100 !== value) return "Enter an amount in cedis, with at most two decimals";
  if (Math.round((value - expected) * 100) !== 0 && !reason.trim()) return `Say why the cash is ${value < expected ? "short" : "over"}`;
  return "";
}
