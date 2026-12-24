/**
 * The words and small rules of the seller's order page: when each step happened, what to do next, what the timeline
 * says and where the money is. Module: pages/seller/lib. Pure functions, no requests; the server decides every fact.
 * Used by SellerOrderDetail and pages/seller/order/. Tests: frontend/tests/seller-order-page.test.ts.
 */
import type { SellerOrderDetail } from "../../../frontApisRoute/vendors";

type Order = SellerOrderDetail;
type Timeline = Order["timeline"];

/** When the order last reached a step of the progress line; "With the rider" also counts from the moment a rider was chosen. */
export function reachedAt(timeline: Timeline, status: string): string | null {
  const last = (wanted: string) => timeline.findLast((entry) => entry.status === wanted)?.at;
  return last(status) ?? (status === "Out for Delivery" ? last("Assigned") : undefined) ?? null;
}

/** The rider as the seller reads them: "Kofi", or "The GreenFarm rider" when the name is missing. */
export const riderName = (order: Pick<Order, "rider">) => order.rider?.firstName || "The GreenFarm rider";

/** One sentence under the progress line: what the seller should do or expect now. Null when nothing is left to do. */
export function nextStep(order: Pick<Order, "status" | "fulfilment" | "canUpdate" | "rider">, mayUpdate: boolean): string | null {
  const own = order.fulfilment === "pickup";
  switch (order.status) {
    case "Order Placed": return mayUpdate ? "Check that you have the goods, then confirm the order." : "This order is waiting to be confirmed.";
    case "Confirmed": return mayUpdate ? "Pack the goods, then mark them ready for pickup." : "The goods are being packed.";
    case "Packed": return own ? "Keep the goods ready. The customer's own rider collects them." : "Keep the goods ready. GreenFarm is choosing a rider to collect them.";
    case "Assigned": return `${riderName(order)} is coming to collect the goods. The order can't be changed now; call GreenFarm if something is wrong.`;
    case "Out for Delivery": return `${riderName(order)} has the goods and is taking them to the customer.`;
    default: return null;
  }
}

/** What each line of the timeline means, in a sentence. A step back to "Packed" is a delivery that didn't happen. */
export function timelineText(timeline: Timeline, index: number, fulfilment: Order["fulfilment"]): { title: string; text: string } {
  const { status } = timeline[index]!, before = timeline[index - 1]?.status;
  switch (status) {
    case "Pre-ordered": return { title: "Pre-order placed", text: "The customer is waiting for the goods to come." };
    case "Order Placed": return { title: "Order placed", text: "The customer placed this order." };
    case "Confirmed": return { title: "Order confirmed", text: "The goods can be supplied." };
    case "Packed":
      if (before === "Assigned") return { title: "Waiting for another rider", text: "The rider couldn't take it. GreenFarm is choosing another one." };
      if (before === "Out for Delivery") return { title: "Delivery didn't go through", text: "GreenFarm is arranging another delivery." };
      return { title: "Order packed", text: "The items were packed and ready for pickup." };
    case "Assigned": return timeline.slice(0, index).some((entry) => entry.status === "Assigned")
      ? { title: "New rider chosen", text: "GreenFarm gave the order to another rider." } : { title: "Rider chosen", text: "GreenFarm gave the order to a rider." };
    case "Out for Delivery": return { title: "Out for delivery", text: "The rider collected the items and is on the way to the customer." };
    case "Delivered": return fulfilment === "pickup" ? { title: "Order collected", text: "The customer's own rider collected the order." } : { title: "Order delivered", text: "The customer has received the order." };
    case "Cancelled": return { title: "Order cancelled", text: "This order won't be delivered." };
    default: return { title: status, text: "" };
  }
}

/** GreenFarm's percentage when every item has the same one; null when they differ, and then each item says its own. */
export function sameRate(items: Order["items"]): number | null {
  const rates = new Set(items.map((item) => item.commissionRate ?? 0));
  return rates.size === 1 ? [...rates][0]! : null;
}

export interface MoneyWords { badge: string; tone: "warning" | "info" | "success" | "neutral"; text: string; /** The part of the text to stress. */ strong?: string }
const days = (count: number) => `${count}-day waiting period`;

/** The "Payout status" card: where the seller's part of this order is. `when` writes a date as the page writes dates. */
export function payoutWords(order: Pick<Order, "status" | "isPaid" | "payout">, when: (at: string) => string): MoneyWords {
  const { state, at, holdDays, open } = order.payout!;
  switch (state) {
    case "paid": return { badge: "Paid to you", tone: "success", text: "GreenFarm sent you this money", strong: at ? `on ${when(at)}.` : "already." };
    case "sending": return { badge: "Being sent", tone: "info", text: "GreenFarm is sending you this money now." };
    case "ready": return { badge: "Available", tone: "success", text: "The waiting period is over.", strong: "This money is ready for withdrawal." };
    case "holding": return { badge: "Pending", tone: "warning", text: `This order's earnings are not yet available for withdrawal. The ${days(holdDays)} ends`, strong: at ? `on ${when(at)}.` : "soon." };
    case "waiting": return { badge: "Pending", tone: "warning", text: "The customer has paid.", strong: "GreenFarm is still checking that the money has arrived." };
  }
  if (order.status !== "Delivered" || !order.isPaid)
    return { badge: "Not yet", tone: "neutral", text: "You earn this once the order is delivered and paid for.", ...(open && holdDays > 0 && { strong: `Then a ${days(holdDays)} starts.` }) };
  return { badge: "Pending", tone: "warning", text: "The order is delivered and paid for. GreenFarm hasn't opened withdrawals yet." };
}
