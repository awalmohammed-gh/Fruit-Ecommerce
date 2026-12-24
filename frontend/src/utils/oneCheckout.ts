/**
 * What the checkout page shows, from the server's prices (pure helpers, no React, no requests; reusable). Module: cart
 * and checkout. Used by hooks/useCheckout.ts, pages/Checkout.tsx and its parts, and the rider's delivery card.
 *
 * - wholeQuote: one seller's prices in the shape of the whole cart's, so the page is the same for both.
 * - deliveryPlan: what comes in each delivery, how, and what is paid when it arrives.
 * - summaryTotals: goods in stock and pre-orders added up.
 * - productsIn: how many different products are bought (each one carries a delivery fee).
 * - undeliverable: the products that can't be brought to the chosen address.
 * - problemText: what changed about one cart line since it was added.
 * - sellerList: "A", "A and B", "A, B and C".
 * - tripStepLabel: the rider's line for a part of a trip ("Part 1 of 2: collect from each seller, deliver together").
 */
import type { OnePart, OneQuote, SellerQuote } from "../frontApisRoute/checkout.ts";
import type { QuoteProblem } from "../frontApisRoute/orders.ts";
import { expectedText, type SaleMode } from "./preorders.ts";

/** "A", "A and B", "A, B and C". */
export function sellerList(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** One seller's quote as a whole quote with one part and one delivery. */
export function wholeQuote({ seller, items, problems, subtotal, deliveryFee, tax, total, currency, paymentMethod, delivery, preorder }: SellerQuote, kind: SaleMode): OneQuote {
  const amounts = { subtotal, deliveryFee, tax, total };
  const part: OnePart = { seller, kind, delivery: 0, items, ...amounts, ...(preorder && { expected: preorder }) };
  return {
    parts: items.length ? [part] : [],
    deliveries: items.length ? [{ kind, together: false, sellers: [seller.name], fee: deliveryFee }] : [],
    problems, total, currency, paymentMethod,
    now: kind === "now" ? amounts : null,
    preorder: kind === "preorder" ? amounts : null,
    delivery: delivery && { ...delivery, unavailable: delivery.available ? [] : [seller.name] },
    terms: preorder?.terms ?? null,
  };
}

/** Adds money in pesewas, so a sum of rounded amounts never drifts. */
const add = (amounts: number[]) => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;

/** The goods in stock and the pre-orders added up. */
export function summaryTotals({ now, preorder }: Pick<OneQuote, "now" | "preorder">) {
  const both = [now, preorder].filter((part) => part !== null);
  return { subtotal: add(both.map((part) => part.subtotal)), deliveryFee: add(both.map((part) => part.deliveryFee)), tax: add(both.map((part) => part.tax)) };
}

/**
 * How many delivery fees the basket carries, as the server counts them: one for each different product in each part. Two
 * sizes of one product are one; a product bought now and also pre-ordered is two, because it comes twice.
 */
export const productsIn = ({ parts }: Pick<OneQuote, "parts">) =>
  parts.reduce((count, part) => count + new Set(part.items.map((line) => line.product)).size, 0);

/**
 * The deliveries as the customer reads them, without naming sellers. `due` is what is paid when each one arrives; they
 * add up to the total. With one delivery of goods in stock it is simply "In stock now"; several are numbered.
 */
export function deliveryPlan({ parts, deliveries }: Pick<OneQuote, "parts" | "deliveries">) {
  const several = deliveries.filter((delivery) => delivery.kind === "now").length > 1;
  return deliveries.map(({ kind, fee }, index) => {
    const own = parts.filter((part) => part.delivery === index);
    const items = own.flatMap((part) => part.items);
    const expected = own[0]?.expected;
    const preorder = kind === "preorder";
    return {
      key: index, preorder, items, fee, tax: add(own.map((part) => part.tax)),
      due: add(own.map((part) => part.total)),
      title: preorder ? "Pre-order" : several ? `Delivery ${index + 1}` : "In stock now",
      how: preorder ? `${expected ? `Expected ${expectedText(expected)}` : "Comes when the goods arrive"}, in its own delivery.` : "One rider brings these items to your door, with one delivery code.",
      notes: items.flatMap((line) => (line.preorder?.note ? [`${line.name}: ${line.preorder.note}`] : [])),
    };
  });
}

/** The products GreenFarm can't bring to the chosen address yet (the server says which sellers' routes are missing). */
export const undeliverable = ({ parts, delivery }: Pick<OneQuote, "parts" | "delivery">) =>
  parts.filter((part) => delivery?.unavailable.includes(part.seller.name)).flatMap((part) => part.items.map((line) => line.name));

/** What changed about one line, as the customer reads it. */
export function problemText(problem: Pick<QuoteProblem, "reason" | "name" | "available">) {
  const { name, available } = problem;
  if (problem.reason === "unavailable") return name ? `${name} is no longer available.` : "A product is no longer available.";
  if (problem.reason === "preorder_closed") return `${name} can't be pre-ordered any more.`;
  if (problem.reason === "preorder_full") return available ? `Only ${available} of ${name} can still be pre-ordered.` : `Every ${name} on pre-order has been taken.`;
  if (problem.reason === "customer_limit") return available ? `You can pre-order ${available} more of ${name}.` : `You have already pre-ordered as many of ${name} as one customer can.`;
  return available ? `Only ${available} of ${name} left.` : `${name} is out of stock.`;
}

/** The rider's line for one part of a trip of `count` parts; `index` counts from 0. */
export const tripStepLabel = (index: number, count: number) =>
  `Part ${index + 1} of ${count}: collect from each seller, then deliver them together`;
