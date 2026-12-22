/**
 * Wording for the one checkout for several sellers (since 2026-12-22). Module: cart and checkout (pure helpers, no
 * React, no requests; reusable). Used by pages/OneCheckout.tsx, components/Checkout/OneCheckoutReview.tsx,
 * pages/CheckoutOrder.tsx and the rider's delivery card.
 *
 * - deliveryLabel: how one delivery of the checkout comes, as the customer reads it before placing the order.
 * - problemText: what changed about one basket line since it was added.
 * - sellerList: "A", "A and B", "A, B and C".
 * - tripStepLabel: the rider's line for a part of a trip ("Part 1 of 2: collect from each seller, deliver together").
 */
import type { QuoteProblem } from "../frontApisRoute/orders.ts";

/** "A", "A and B", "A, B and C". */
export function sellerList(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * How one delivery comes. `inStock` is how many deliveries bring goods in stock: with only one, a seller travelling
 * alone is simply "delivered to your door".
 */
export function deliveryLabel(delivery: { kind: "now" | "preorder"; together: boolean; sellers: string[] }, inStock: number) {
  const who = sellerList(delivery.sellers);
  if (delivery.kind === "preorder") return `${who}'s pre-order comes in its own delivery, when the goods arrive.`;
  if (delivery.together) return `One rider collects from ${who} and brings everything together: one delivery code, one payment.`;
  if (inStock > 1) return `${who}'s items come in a separate delivery, because they are collected in another region.`;
  return `${who}'s items are delivered to your door.`;
}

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
