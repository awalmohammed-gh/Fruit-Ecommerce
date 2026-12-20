/**
 * The customer's receipt for a paid order. Module: orders.
 * Used by services/orders.ts (present: what the customer's pages get), orderEmails.ts (the emailed receipt) and
 * riderPayments.ts (the notice about a payment).
 *
 * A receipt is worked out from the order each time and never stored: the order's items and amounts can't change, and it
 * is paid once. Cash has a receipt as soon as it is recorded. Mobile money has one only after the office has found the
 * money, because until then GreenFarm has only the transaction ID the rider typed (services/riderPayments.ts), or at
 * once when the customer paid on their order page and Paystack confirmed it (services/paystack.ts).
 */
import type { OrderDocument } from "../models/Order.js";

type Paid = Pick<OrderDocument, "isPaid" | "fulfilment"> & {
  number?: string | null | undefined;
  payment?: OrderDocument["payment"] | undefined;
};

/** What the customer is told about the money. A payment the office can't find is still "checking" to them: staff call. */
export type CustomerPaymentState = "received" | "checking" | "confirmed";
export const customerPaymentState = (payment: {
  method: string;
  check?: { state: string } | null | undefined;
}): CustomerPaymentState =>
  payment.method === "cash"
    ? "received"
    : payment.check?.state === "confirmed"
      ? "confirmed"
      : "checking";

/** The order's receipt: its number and how it was paid. Null while nothing is paid or mobile money is being checked. */
export function receiptOf(
  order: Paid,
): { number: string; paidBy: string } | null {
  if (
    !order.isPaid ||
    (order.payment && customerPaymentState(order.payment) === "checking")
  )
    return null;
  const paidBy = order.payment
    ? order.payment.method === "cash"
      ? "Cash"
      : order.payment.provider === "paystack"
        ? "Mobile money (Paystack)"
        : "Mobile money"
    : // Collected at the store, or delivered before payments were recorded.
      order.fulfilment === "pickup"
      ? "Cash at the GreenFarm counter"
      : "Paid on delivery";
  return { number: `R-${order.number}`, paidBy };
}
