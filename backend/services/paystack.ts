/**
 * Mobile money on the customer's order page, through Paystack. Module: delivery.
 * Used by controllers/momoController.ts (paying, checking, cancelling, Paystack's notices), controllers/deliveryController.ts
 * and riderPaymentController.ts (completing a delivery), controllers/orderController.ts (what the customer's page shows).
 * Dependencies: models/MomoPayment.ts, models/Order.ts, services/riderPayments.ts (notifyPayment), Paystack's API.
 *
 * How it goes: the rider taps "I've arrived"; the customer's order page then offers cash or mobile money. Mobile money
 * opens Paystack's own page (mobile money only), where the customer approves the payment on their phone. Paystack tells
 * GreenFarm (the webhook), and GreenFarm asks Paystack again before believing it (verify). Only then is the order paid:
 * the customer gets the receipt, and the rider is told not to take cash.
 *
 * Rules:
 * - The secret key stays on the server. The browser only ever gets Paystack's page address.
 * - Nothing a browser or a notice says is trusted: the payment is always read back from Paystack, and the amount,
 *   currency and reference must be what GreenFarm asked for.
 * - Recording is done once, in a transaction, however many notices or checks arrive (Paystack can send a notice twice).
 * - While a payment is pending the rider can't record cash or a typed mobile money payment, so nobody pays twice.
 *   The customer can cancel it and pay cash; a check also releases it once Paystack says it failed or was left unfinished.
 * - Money that arrives for an order already paid or cancelled is never added to it: the office is told, to refund it.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ClientSession, Types } from "mongoose";
type Id = Types.ObjectId;
import MomoPayment, {
  type MomoPaymentDocument,
} from "../models/MomoPayment.js";
import Order, { type OrderDocument } from "../models/Order.js";
import { HttpError } from "../middleware/errors.js";
import { roundMoney } from "../config/pricing.js";
import { createNotification, notifyAdmin } from "./notifications.js";
import { notifyPayment } from "./riderPayments.js";
import { transaction } from "./orders.js";
// Only called inside functions, so the two services can use each other (delivery.ts reads paystackOn).
import { finishPaidDelivery } from "./delivery.js";
import type { AppConfig } from "../types.js";

type Settings = NonNullable<AppConfig["paystack"]>;
const PAYSTACK_API = "https://api.paystack.co";
// A payment left unfinished this long stops holding up the rider: Paystack's page has been open for 15 minutes.
export const UNFINISHED_AFTER_MS = 15 * 60_000;

/**
 * The secret key from PAYSTACK_SECRET_KEY, or TEST_SECRET_KEY (the name used while trying Paystack's test mode). A
 * value that isn't a Paystack secret key (a public key put in the wrong place, say) turns the payment off with a warning
 * instead of stopping the server. The key itself is never written to a log.
 */
export function paystackFromEnv(): Settings | null {
  const secretKey = (
    process.env.PAYSTACK_SECRET_KEY ||
    process.env.TEST_SECRET_KEY ||
    ""
  ).trim();
  if (!secretKey) return null;
  if (!/^sk_(test|live)_[A-Za-z0-9]+$/.test(secretKey)) {
    console.warn(
      "The Paystack secret key (PAYSTACK_SECRET_KEY or TEST_SECRET_KEY) should start with sk_test_ or sk_live_. Mobile money on the order page is off until it does.",
    );
    return null;
  }
  return { secretKey };
}

// Set once by createApp, like the other features that work outside a request (services/orderEmails.ts).
let settings: Settings | null = null;
export function usePaystack(value: Settings | null) {
  settings = value;
}
/** Whether customers can pay by mobile money on their order page. */
export const paystackOn = () => settings !== null;

class PaystackUnavailable extends HttpError {
  constructor(reason: string) {
    super(
      502,
      "Mobile money payment isn't working right now. Try again in a minute, or pay the rider in cash.",
      {},
      `Paystack: ${reason}`.slice(0, 300),
    );
  }
}

/** One call to Paystack's API with the secret key. Null when Paystack answers that the transaction doesn't exist. */
async function paystackCall<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T | null> {
  if (!settings)
    throw new HttpError(
      503,
      "Paying by mobile money here isn't available. Pay the rider in cash.",
    );
  let response: Response;
  try {
    response = await fetch(`${settings.apiUrl ?? PAYSTACK_API}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${settings.secretKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new PaystackUnavailable(
      (error as Error).name === "TimeoutError"
        ? "no answer in 15 seconds"
        : "could not be reached",
    );
  }
  const body = (await response.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: T;
  } | null;
  if (
    response.status === 404 ||
    (response.status === 400 && /not found/i.test(body?.message ?? ""))
  )
    return null;
  if (!response.ok || body?.status !== true || !body.data)
    throw new PaystackUnavailable(`${response.status} ${body?.message ?? ""}`);
  return body.data;
}

/** What Paystack says about one transaction (only the fields used here). */
export interface PaystackTransaction {
  id?: number;
  status: string;
  reference: string;
  amount: number;
  currency: string;
  channel?: string;
  paid_at?: string | null;
}
const verify = (reference: string) =>
  paystackCall<PaystackTransaction>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );

/**
 * Whether a notice really came from Paystack: its x-paystack-signature header is the HMAC-SHA512 of the body exactly as
 * sent, keyed with the secret key. Compared in constant time.
 */
export function signedByPaystack(body: Buffer, signature: string | undefined) {
  if (!settings || !signature || !/^[a-f0-9]{128}$/i.test(signature))
    return false;
  const expected = createHmac("sha512", settings.secretKey)
    .update(body)
    .digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

/** Whether the order has a mobile money payment still open on Paystack (so the rider must not take cash). */
export const momoPending = (
  orderId: Id,
  session: ClientSession | null = null,
) =>
  MomoPayment.exists({ order: orderId, state: "pending" })
    .session(session)
    .then(Boolean);
/** Of these orders, those with a mobile money payment still open, by order ID. */
export async function momoPendingFor(orderIds: Id[]) {
  if (!orderIds.length) return new Set<string>();
  return new Set(
    (
      await MomoPayment.find({ order: { $in: orderIds }, state: "pending" })
        .select("order")
        .lean()
    ).map((row) => String(row.order)),
  );
}
export const momoPendingError = () =>
  new HttpError(
    409,
    'The customer is paying by mobile money on their order page. Tap "Check payment", or ask them to cancel it there before you take cash.',
  );

/** Why the customer can't pay by mobile money on their order page right now; null when they can. */
export function cannotPayOnline(
  order: Pick<
    OrderDocument,
    | "isPaid"
    | "status"
    | "fulfilment"
    | "deliveryStatus"
    | "riderArrivedAt"
    | "deliveryPartner"
  >,
) {
  if (order.isPaid) return "This order is already paid";
  if (order.status === "Cancelled") return "This order was cancelled";
  if (order.fulfilment === "pickup")
    return "Orders collected by your own rider are paid at the GreenFarm counter";
  if (
    order.status !== "Out for Delivery" ||
    order.deliveryStatus !== "On The Way" ||
    !order.deliveryPartner ||
    !order.riderArrivedAt
  )
    return "You can pay here once your rider has arrived with your order";
  return null;
}

/**
 * Starts a payment for the customer's order, or returns the one already open. Paystack's page offers mobile money only,
 * and comes back to the order page when the customer is done.
 * Writes: a MomoPayment (pending), then Paystack's page address on it. Calls Paystack once (none for a second tap).
 * @throws 409 when the order can't be paid here (see cannotPayOnline); 502 when Paystack doesn't answer.
 */
export async function startPayment(order: OrderDocument, siteUrl: string) {
  if (!settings)
    throw new HttpError(
      503,
      "Paying by mobile money here isn't available. Pay the rider in cash.",
    );
  const reason = cannotPayOnline(order);
  if (reason) throw new HttpError(409, reason);
  const open = await MomoPayment.findOne({
    order: order._id,
    state: "pending",
  });
  if (open?.authorizationUrl) return open;
  // Another tap is opening this payment on Paystack right now (or did, and its answer was lost).
  const opening = () =>
    new HttpError(
      409,
      "Your payment is being opened. Wait a moment, then tap Pay again.",
    );
  if (open) {
    if (Date.now() - open.createdAt.getTime() < 30_000) throw opening();
    await MomoPayment.updateOne(
      { _id: open._id, state: "pending", authorizationUrl: "" },
      { state: "failed", note: "Paystack could not start the payment" },
    );
  }
  const amount = roundMoney(order.total);
  const number = String(order.number);
  // Who pays and for what: kept on the try, and shown on Paystack's dashboard next to the payment.
  const customerName = (order.customer?.name ?? order.shippingAddress?.fullName ?? "").slice(0, 120);
  const items = order.items.map((item) => ({
    name: item.name.slice(0, 200),
    unit: (item.unit ?? "").slice(0, 60),
    quantity: item.quantity,
    price: item.price,
  }));
  const bought = items
    .map((item) => `${item.quantity} × ${item.name}${item.unit ? ` (${item.unit})` : ""}`)
    .join(", ");
  let attempt: MomoPaymentDocument;
  try {
    attempt = await MomoPayment.create({
      order: order._id,
      user: order.user,
      number,
      amount,
      pesewas: Math.round(amount * 100),
      reference: `GF-${number}-${randomBytes(5).toString("hex").toUpperCase()}`,
      partner: order.deliveryPartner ?? null,
      customerName,
      items,
    });
  } catch (error) {
    // Two taps at the same moment: the second waits for the first one's payment page.
    throw (error as { code?: number }).code === 11000 ? opening() : error;
  }
  const started = await paystackCall<{
    authorization_url: string;
    reference: string;
  }>("/transaction/initialize", {
    method: "POST",
    body: {
      email: order.customer?.email ?? "",
      amount: attempt.pesewas,
      currency: "GHS",
      reference: attempt.reference,
      channels: ["mobile_money"],
      callback_url: `${siteUrl}/my-orders/${order._id}?momo=${encodeURIComponent(attempt.reference)}`,
      metadata: {
        orderId: String(order._id),
        orderNumber: number,
        customerName,
        items,
        // What Paystack's dashboard shows with the payment.
        custom_fields: [
          { display_name: "Customer", variable_name: "customer_name", value: customerName },
          { display_name: "Order", variable_name: "order_number", value: `#${number}` },
          { display_name: "Items", variable_name: "items", value: bought.length > 500 ? `${bought.slice(0, 499)}…` : bought },
        ],
        cancel_action: `${siteUrl}/my-orders/${order._id}`,
      },
    },
  }).catch(async (error: unknown) => {
    // Nothing was opened on Paystack, so nothing holds up the rider.
    await MomoPayment.updateOne(
      { _id: attempt._id, state: "pending" },
      { state: "failed", note: "Paystack could not start the payment" },
    );
    throw error;
  });
  if (
    !started?.authorization_url ||
    !/^https:\/\//.test(started.authorization_url)
  ) {
    await MomoPayment.updateOne(
      { _id: attempt._id, state: "pending" },
      { state: "failed", note: "Paystack gave no payment page" },
    );
    throw new PaystackUnavailable("no authorization_url");
  }
  attempt.authorizationUrl = started.authorization_url;
  await MomoPayment.updateOne(
    { _id: attempt._id },
    { authorizationUrl: started.authorization_url },
  );
  return attempt;
}

const money = (amount: number) => `GH₵${amount.toFixed(2)}`;

/**
 * Records the money on the order, in the caller's transaction: Paystack has confirmed exactly what was asked for. The
 * customer gets the receipt (notice and email), and the rider who has the order now is told not to take cash.
 * An order already paid or cancelled keeps what it has; the office is told to refund this money.
 */
async function recordPaystack(
  attempt: MomoPaymentDocument,
  found: PaystackTransaction,
  session: ClientSession,
) {
  const order = await Order.findById(attempt.order).session(session);
  if (!order)
    throw new Error(
      `Order ${String(attempt.order)} for Paystack payment ${attempt.reference} is missing`,
    );
  const paidAt = found.paid_at ? new Date(found.paid_at) : new Date();
  const paystack = {
    status: found.status,
    id: found.id,
    channel: found.channel,
    paidAt,
  };
  if (order.isPaid || order.status === "Cancelled") {
    attempt.set({
      state: "paid-twice",
      paystack,
      note: order.isPaid
        ? "The order was already paid"
        : "The order was cancelled",
    });
    await attempt.save({ session });
    await notifyAdmin(
      "systemAlerts",
      {
        title: "Mobile money to refund",
        message: `A mobile money payment of ${money(attempt.amount)} (Paystack reference ${attempt.reference}) arrived for order #${order.number}, which was already ${order.isPaid ? "paid" : "cancelled"}. Refund it from the Paystack dashboard.`,
        link: `/admin/orders?q=${encodeURIComponent(order.number ?? "")}`,
      },
      session,
    );
    return;
  }
  const partner = (order.deliveryPartner ??
    attempt.partner) as Types.ObjectId | null;
  if (!partner)
    throw new Error(
      `Order ${order.number} has no rider for Paystack payment ${attempt.reference}`,
    );
  order.set("payment", {
    method: "mobile-money",
    provider: "paystack",
    amount: attempt.amount,
    reference: attempt.reference,
    at: paidAt,
    partner,
    itemsChecked: false,
    check: {
      state: "confirmed",
      note: `Paystack transaction ${found.id ?? ""}`.trim(),
      by: "Paystack",
      at: new Date(),
    },
  });
  order.isPaid = true;
  order.paidAt = paidAt;
  await order.save({ session });
  attempt.set({ state: "paid", paystack });
  await attempt.save({ session });
  await notifyPayment(order, session, "confirmed");
  // The rider already checked the customer's code: the delivery is done now.
  const finished = await finishPaidDelivery(order, session);
  if (order.deliveryPartner && order.assignment)
    await createNotification(
      {
        audience: "individual",
        recipient: String(order.deliveryPartner),
        recipientAccount: "partner",
        type: "payment",
        title: finished ? `Order #${order.number} is paid and delivered` : `Order #${order.number} is paid`,
        message: finished
          ? `The customer paid ${money(attempt.amount)} by mobile money. Do not take cash. Hand over the items: the delivery is complete.`
          : `The customer paid ${money(attempt.amount)} by mobile money. Do not take cash. Check the customer's code, then hand over the items.`,
        link: `/delivery-partner/deliveries/${order.assignment}`,
      },
      session,
    );
}

/**
 * Brings one payment up to date with Paystack and returns its state. Safe to call any number of times, from Paystack's
 * notice or from a "Check payment" tap: once paid, nothing changes again.
 * - Paystack says success with the right amount and currency: the order is paid (recordPaystack).
 * - Success with anything else: marked "problem" and the office is told; the order stays unpaid.
 * - Failed or reversed, or left unfinished for 15 minutes: marked failed, and the rider can take cash.
 * - Still going: stays pending.
 * A payment the customer cancelled is still recorded if the money arrives after all (it is refunded if they paid cash).
 * @returns null when GreenFarm has no payment with this reference.
 */
export async function settlePayment(reference: string, now = new Date()) {
  const attempt = await MomoPayment.findOne({ reference });
  if (!attempt) return null;
  if (!["pending", "failed", "cancelled"].includes(attempt.state))
    return attempt.state;
  const found = await verify(reference);
  const status = found?.status ?? "missing";
  const right =
    found !== null &&
    found.reference === reference &&
    found.amount === attempt.pesewas &&
    found.currency === "GHS";
  if (status === "success") {
    return transaction(async (session) => {
      const current = await MomoPayment.findById(attempt._id).session(session);
      if (
        !current ||
        !["pending", "failed", "cancelled"].includes(current.state)
      )
        return current?.state ?? null;
      if (right) await recordPaystack(current, found, session);
      else {
        current.set({
          state: "problem",
          paystack: { status, id: found?.id },
          note: `Paystack reported ${found?.amount} ${found?.currency}, expected ${attempt.pesewas} GHS`,
        });
        await current.save({ session });
        await notifyAdmin(
          "systemAlerts",
          {
            title: "Mobile money payment to check",
            message: `Paystack reported a payment for order #${attempt.number} (reference ${reference}) that doesn't match the ${money(attempt.amount)} asked for. Check it in the Paystack dashboard.`,
            link: `/admin/orders?q=${encodeURIComponent(attempt.number)}`,
          },
          session,
        );
      }
      return current.state;
    });
  }
  if (attempt.state !== "pending") return attempt.state;
  const unfinished =
    ["abandoned", "missing"].includes(status) &&
    now.getTime() - attempt.createdAt.getTime() >= UNFINISHED_AFTER_MS;
  if (["failed", "reversed"].includes(status) || unfinished) {
    await MomoPayment.updateOne(
      { _id: attempt._id, state: "pending" },
      {
        state: "failed",
        paystack: { status },
        note: unfinished
          ? "Not finished on Paystack within 15 minutes"
          : `Paystack: ${status}`,
      },
    );
    return "failed";
  }
  if (found && attempt.paystack?.status !== status)
    await MomoPayment.updateOne(
      { _id: attempt._id },
      { "paystack.status": status },
    );
  return "pending";
}

/** The customer's open payment for this order, brought up to date with Paystack. Null when there is none. */
export async function settleOpenPayment(orderId: Id) {
  const open = await MomoPayment.findOne({ order: orderId, state: "pending" })
    .select("reference")
    .lean();
  return open ? settlePayment(open.reference) : null;
}

/**
 * The customer chose cash after all: their open payment is closed, unless Paystack already has the money (then it is
 * recorded instead). The rider is told they can take cash.
 * @returns the payment's state afterwards: "cancelled", or "paid" when the money had already arrived.
 */
export async function cancelOpenPayment(order: OrderDocument) {
  const state = await settleOpenPayment(order._id);
  if (state !== "pending") return state;
  return transaction(async (session) => {
    const closed = await MomoPayment.findOneAndUpdate(
      { order: order._id, state: "pending" },
      { state: "cancelled", note: "The customer chose to pay cash" },
      { session },
    );
    if (closed && order.deliveryPartner && order.assignment)
      await createNotification(
        {
          audience: "individual",
          recipient: String(order.deliveryPartner),
          recipientAccount: "partner",
          type: "payment",
          title: `Order #${order.number}: customer will pay cash`,
          message: `The customer cancelled their mobile money payment. Take ${money(roundMoney(order.total))} in cash or have them pay again.`,
          link: `/delivery-partner/deliveries/${order.assignment}`,
        },
        session,
      );
    return "cancelled" as const;
  });
}
