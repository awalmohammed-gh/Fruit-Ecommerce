/**
 * Mobile money at the customer's door, through Paystack. Module: delivery.
 * Used by controllers/momoController.ts (the rider's request, code, check and cancel; Paystack's notices),
 * controllers/deliveryController.ts and riderPaymentController.ts (completing a delivery), controllers/orderController.ts
 * (what the customer's page shows). Dependencies: models/MomoPayment.ts, models/Order.ts, services/riderPayments.ts
 * (notifyPayment), Paystack's charge, submit_otp and verify APIs.
 *
 * How it goes (since 2026-12-22): customers never pay on their order page. At the door, once the customer's code is
 * checked, the rider types the customer's mobile money number and network; Paystack charges that number for the order's
 * exact total, and the customer approves the prompt on their own phone with their PIN (chargeAtDoor). Some networks
 * first send the customer a one-time code, which the rider types in (submitDoorCode). Paystack tells GreenFarm (the
 * webhook), and GreenFarm asks Paystack again before believing it (verify). Only then is the order paid: the customer
 * gets the receipt, the delivery finishes by itself, and the rider is told not to take cash.
 * Payments customers started on their order page before then are still checked and recorded the same way.
 * Trips (since 2026-12-22, services/trips.ts): when one rider brings parts from several sellers of one checkout, one
 * request asks for all of them added up. The request is kept on the trip's first part still due (MomoPayment.order),
 * with the trip and every part it pays for; "is a request waiting?" is then asked of the whole trip (scopeOf). Once
 * Paystack confirms it, every part is paid, each with its own amount, and delivered together.
 *
 * Rules:
 * - The secret key stays on the server. The rider's page never sees it, nor the customer's full number once sent.
 * - Nothing a browser or a notice says is trusted: the payment is always read back from Paystack, and the amount,
 *   currency and reference must be what GreenFarm asked for.
 * - Recording is done once, in a transaction, however many notices or checks arrive (Paystack can send a notice twice).
 * - While a request is pending the rider can't record cash or a typed mobile money payment, so nobody pays twice.
 *   The rider can cancel it and take cash; a check also releases it once Paystack says it failed, or after
 *   DOOR_PROMPT_MS without approval.
 * - Money that arrives for an order already paid or cancelled is never added to it: the office is told, to refund it.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ClientSession, Types } from "mongoose";
type Id = Types.ObjectId;
import MomoPayment, {
  type MomoPaymentDocument,
} from "../models/MomoPayment.js";
import Order, { type OrderDocument } from "../models/Order.js";
import type { AssignmentDocument } from "../models/DeliveryAssignment.js";
import { HttpError } from "../middleware/errors.js";
import { roundMoney } from "../config/pricing.js";
import { createNotification, notifyAdmin } from "./notifications.js";
import { notifyPayment } from "./riderPayments.js";
import { transaction } from "./orders.js";
// Only called inside functions, so the two services can use each other (delivery.ts reads paystackOn).
import { finishPaidDelivery } from "./delivery.js";
import { paymentReference, riderTrip, tripNumber } from "./trips.js";
import type { AppConfig } from "../types.js";
import { sameId } from "../config/filledIndex.js";

type Settings = NonNullable<AppConfig["paystack"]>;
const PAYSTACK_API = "https://api.paystack.co";
// An order-page payment (before 2026-12-22) left unfinished this long stops holding up the rider.
export const UNFINISHED_AFTER_MS = 15 * 60_000;
const NOT_SET_UP = "Mobile money through GreenFarm isn't set up. Take the payment in cash.";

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
      "The Paystack secret key (PAYSTACK_SECRET_KEY or TEST_SECRET_KEY) should start with sk_test_ or sk_live_. Mobile money at the door is off until it does.",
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
/** Whether riders can ask for mobile money at the door through Paystack. */
export const paystackOn = () => settings !== null;
/** A test key moves pretend money only. */
export const paystackTestKey = () => !!settings?.secretKey.startsWith("sk_test_");

/** `refusal`: Paystack read the request and said no, in its own words. Without it, we can't know what Paystack did. */
export class PaystackUnavailable extends HttpError {
  constructor(reason: string, public refusal?: string) {
    super(
      502,
      "Mobile money isn't working right now. Try again in a minute, or pay in cash.",
      {},
      `Paystack: ${reason}`.slice(0, 300),
    );
  }
}

/** One call to Paystack's API with the secret key. Null when Paystack answers that the transaction doesn't exist. Also used by services/paystackTransfers.ts. */
export async function paystackCall<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T | null> {
  if (!settings)
    throw new HttpError(503, NOT_SET_UP);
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
    throw new PaystackUnavailable(
      `${response.status} ${body?.message ?? ""}`,
      response.status >= 400 && response.status < 500 && response.status !== 408
        ? (body?.message ?? "it refused the request").slice(0, 200)
        : undefined,
    );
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
 * Opens a payment on Paystack's own page, where the payer chooses mobile money or a card; nothing of theirs passes
 * through GreenFarm. Used by services/brandPay.ts. Gives the page's address.
 */
export async function openCheckout(body: { email: string; amount: number; reference: string; callback_url?: string; metadata: object }) {
  const data = await paystackCall<{ authorization_url?: string }>("/transaction/initialize", { method: "POST", body: { ...body, currency: "GHS" } });
  if (!data?.authorization_url?.startsWith("https://")) throw new PaystackUnavailable("no payment page");
  return data.authorization_url;
}
/** What Paystack says about one transaction; null when it doesn't know the reference. Also used by services/boosts.ts. */
export const verifyTransaction = verify;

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

/** The requests that concern an order: its own, and for an order in a trip, the trip's. */
const scopeOf = (orderId: Id, trip?: Id | null) => (trip ? { $or: [{ order: orderId }, { trip: sameId(trip) }] } : { order: orderId });
/** Whether the order (or its trip) has a mobile money request still open on Paystack (so the rider must not take cash). */
export const momoPending = (
  orderId: Id,
  session: ClientSession | null = null,
  trip: Id | null = null,
) =>
  MomoPayment.exists({ ...scopeOf(orderId, trip), state: "pending" })
    .session(session)
    .then(Boolean);
/** Of these orders and trips, those with a mobile money payment still open, by order ID and by trip ID. */
export async function momoPendingFor(orderIds: Id[], tripIds: Id[] = []) {
  if (!orderIds.length && !tripIds.length) return new Set<string>();
  const rows = await MomoPayment.find({ $or: [{ order: { $in: orderIds } }, ...(tripIds.length ? [{ trip: { $in: tripIds, $type: "objectId" as const } }] : [])], state: "pending" })
    .select("order trip")
    .lean();
  return new Set(rows.flatMap((row) => [String(row.order), ...(row.trip ? [String(row.trip)] : [])]));
}
export const momoPendingError = () =>
  new HttpError(
    409,
    'A mobile money request is waiting for the customer to approve. Tap "Check payment", or cancel the request before you take cash.',
  );

const money = (amount: number) => `GH₵${amount.toFixed(2)}`;

/** The networks Paystack charges in Ghana, by its provider code. */
export const MOMO_NETWORKS = { mtn: "MTN", vod: "Telecel", atl: "AirtelTigo" } as const;
export type MomoNetwork = keyof typeof MOMO_NETWORKS;
export const isMomoNetwork = (value: unknown): value is MomoNetwork => typeof value === "string" && Object.hasOwn(MOMO_NETWORKS, value);
// Requests a rider may send for one order (declined, failed and cancelled ones count), so a customer is never flooded.
export const DOOR_TRIES = 3;
// A door request not approved in this time stops holding up the rider: the prompt on the customer's phone is long gone.
export const DOOR_PROMPT_MS = 10 * 60_000;

/** A Ghana mobile number as 0XXXXXXXXX, from "024 123 4567", "+233 24 123 4567" or "233241234567"; null otherwise. */
export function momoPhone(raw: unknown) {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s\-().]/g, "");
  const local = /^\+?233\d{9}$/.test(digits) ? `0${digits.slice(-9)}` : digits;
  return /^0[25]\d{8}$/.test(local) ? local : null;
}
// The usual first three digits of each network's numbers. Numbers can move network, so the rider confirms it.
const PREFIXES: Record<MomoNetwork, string[]> = { mtn: ["024", "025", "053", "054", "055", "059"], vod: ["020", "050"], atl: ["026", "027", "056", "057"] };
export const guessNetwork = (phone: string) => (Object.keys(PREFIXES) as MomoNetwork[]).find((network) => PREFIXES[network].includes(phone.slice(0, 3))) ?? null;
/** What is kept and shown of a number: 024•••••67. */
export const maskPhone = (phone: string) => `${phone.slice(0, 3)}•••••${phone.slice(-2)}`;

/** Why the rider can't ask for mobile money on this delivery right now; null when they can. */
export function cannotChargeAtDoor(
  order: Pick<OrderDocument, "isPaid" | "status" | "fulfilment" | "assignment" | "deliveryPartner">,
  assignment: Pick<AssignmentDocument, "_id" | "active" | "status" | "codeCheckedAt" | "deliveryPartner">,
) {
  if (order.isPaid) return "This order is already paid";
  if (order.status === "Cancelled") return "This order was cancelled";
  if (order.fulfilment === "pickup") return "Orders collected by the customer's own rider are paid at the GreenFarm counter";
  if (!assignment.active || assignment.status !== "On The Way" || order.status !== "Out for Delivery"
    || !order.assignment?.equals(assignment._id) || !order.deliveryPartner?.equals(assignment.deliveryPartner))
    return "Start the delivery before asking for payment";
  if (!assignment.codeCheckedAt) return "Check the customer's delivery code first, then ask for mobile money.";
  return null;
}

const WAITING = "A payment request is already waiting for the customer. Ask them to approve it on their phone, or cancel it first.";
/** What the rider is told after a request or a code: "code" means the customer's network sent them a one-time code. */
export type DoorAnswer = { state: "paid" | "pending" | "code" | "failed" | "problem"; message: string };
export interface ChargeData { status?: string; reference?: string; display_text?: string; message?: string; gateway_response?: string }

/**
 * One call to Paystack's charge API. Unlike paystackCall, a refused charge (a wrong number, not enough money) is an
 * answer, not an error: Paystack sends what happened in data. Only an unreachable or broken Paystack throws.
 */
export async function chargeCall(path: string, body: unknown) {
  if (!settings) throw new HttpError(503, NOT_SET_UP);
  let response: Response;
  try {
    response = await fetch(`${settings.apiUrl ?? PAYSTACK_API}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.secretKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new PaystackUnavailable((error as Error).name === "TimeoutError" ? "no answer in 30 seconds" : "could not be reached");
  }
  const answer = (await response.json().catch(() => null)) as { status?: boolean; message?: string; data?: ChargeData } | null;
  if (!answer || response.status >= 500 || response.status === 401 || response.status === 403)
    throw new PaystackUnavailable(`${response.status} ${answer?.message ?? ""}`);
  const data = answer.data && typeof answer.data === "object" ? answer.data : null;
  const said = String(data?.gateway_response || data?.message || answer.message || "").replace(/\s+/g, " ").trim().slice(0, 200);
  return { data, said };
}

/** Saves what Paystack said about a door request and turns it into what the rider is told. */
async function afterCharge(attempt: MomoPaymentDocument, data: ChargeData | null, said: string): Promise<DoorAnswer> {
  const status = data?.status ?? "failed";
  if (status === "success") {
    // Paid at once (rare): read back from Paystack and recorded like any other payment.
    const state = await settlePayment(attempt.reference);
    if (state === "paid") return { state: "paid", message: "Paid by mobile money. Do not take cash: hand over the items." };
    if (state === "problem") return { state: "problem", message: "GreenFarm is checking this payment. Call GreenFarm before you hand over the items." };
    return { state: "pending", message: "Waiting for Paystack to confirm the payment." };
  }
  const display = String(data?.display_text ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (["failed", "declined", "abandoned", "reversed"].includes(status)) {
    await MomoPayment.updateOne({ _id: attempt._id, state: "pending" }, { state: "failed", paystack: { status }, note: `Paystack: ${said || status}`.slice(0, 300) });
    return { state: "failed", message: `The payment didn't go through${said ? `: ${said}` : "."} Check the number and network and try again, or take cash.` };
  }
  await MomoPayment.updateOne({ _id: attempt._id, state: "pending" }, { "paystack.status": status.slice(0, 40), display });
  if (status === "send_otp")
    return { state: "code", message: "Request sent. The customer's network sent them a one-time code: ask for it and type it in." };
  return { state: "pending", message: "Sent. Ask the customer to approve it on their phone with their mobile money PIN." };
}

/**
 * The rider asks for mobile money at the door: Paystack charges the customer's number for the order's exact total, and
 * the customer approves the prompt on their own phone with their PIN (some networks first send a one-time code, which
 * the rider types in: submitDoorCode). The amount always comes from the order, never from the rider. Only the rider who
 * has the delivery, once the customer's code was checked, one request at a time, at most DOOR_TRIES per order.
 * Writes: a MomoPayment (via "door", the number masked), the rider's arrival on the order, a notice to the customer.
 * @throws 409 when it can't be asked now; 503 without Paystack; 502 when Paystack can't be reached (nothing is left open).
 */
export async function chargeAtDoor(order: OrderDocument, assignment: AssignmentDocument, phone: string, network: MomoNetwork): Promise<DoorAnswer> {
  if (!settings) throw new HttpError(503, NOT_SET_UP);
  const reason = cannotChargeAtDoor(order, assignment);
  if (reason) throw new HttpError(409, reason);
  // A trip is paid as a whole: every part still due must be with this rider, on its way, with the code checked.
  const due = order.trip ? await tripDue(order, assignment) : [order];
  const anchor = due[0]!;
  if (await momoPending(order._id, null, order.trip)) throw new HttpError(409, WAITING);
  if (await MomoPayment.countDocuments({ ...scopeOf(order._id, order.trip), via: "door" }) >= DOOR_TRIES)
    throw new HttpError(409, `${DOOR_TRIES} payment requests were already sent for this order. Take cash, or call GreenFarm.`);
  const amount = roundMoney(due.reduce((total, part) => total + Math.round(part.total * 100), 0) / 100);
  // The record keeps the first part's number (the office finds it by that); the customer reads the checkout's.
  const number = String(anchor.number);
  const shown = order.trip ? tripNumber(order.parentOrderId) || number : number;
  // Who pays and for what: kept on the try, and shown on Paystack's dashboard next to the payment.
  const customerName = (order.customer?.name ?? order.shippingAddress?.fullName ?? "").slice(0, 120);
  const items = due.flatMap((part) => part.items).map((item) => ({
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
      order: anchor._id, user: order.user, number, amount, pesewas: Math.round(amount * 100),
      reference: `GF-${number}-${randomBytes(5).toString("hex").toUpperCase()}`,
      partner: assignment.deliveryPartner, customerName, items,
      via: "door", phone: maskPhone(phone), network,
      ...(order.trip && { trip: order.trip, orders: due.map((part) => part._id) }),
    });
  } catch (error) {
    // Two taps at the same moment: the second finds the first one's request.
    throw (error as { code?: number }).code === 11000 ? new HttpError(409, WAITING) : error;
  }
  let answer: Awaited<ReturnType<typeof chargeCall>>;
  try {
    answer = await chargeCall("/charge", {
      email: order.customer?.email ?? "",
      amount: attempt.pesewas,
      currency: "GHS",
      reference: attempt.reference,
      mobile_money: { phone, provider: network },
      metadata: {
        orderId: String(anchor._id),
        orderNumber: number,
        ...(order.trip && { orderNumbers: due.map((part) => String(part.number)) }),
        customerName,
        items,
        // What Paystack's dashboard shows with the payment.
        custom_fields: [
          { display_name: "Customer", variable_name: "customer_name", value: customerName },
          { display_name: "Order", variable_name: "order_number", value: due.map((part) => `#${part.number}`).join(", ") },
          { display_name: "Items", variable_name: "items", value: bought.length > 500 ? `${bought.slice(0, 499)}…` : bought },
          { display_name: "Asked for by", variable_name: "collected_by", value: "Rider at the door" },
        ],
      },
    });
  } catch (error) {
    // Paystack wasn't reached: nothing was asked of the customer, so nothing holds up the rider.
    await MomoPayment.updateOne({ _id: attempt._id, state: "pending" }, { state: "failed", note: "Paystack could not be reached" });
    throw error;
  }
  const result = await afterCharge(attempt, answer.data, answer.said);
  if (result.state === "pending" || result.state === "code") {
    await Order.updateMany({ _id: { $in: due.map((part) => part._id) }, riderArrivedAt: null }, { riderArrivedAt: new Date() });
    const networkName = MOMO_NETWORKS[network];
    await createNotification({
      audience: "individual", recipient: String(order.user), recipientAccount: "customer", type: "payment",
      title: "Approve the payment on your phone",
      message: result.state === "code"
        ? `Your rider asked for ${money(amount)} by mobile money for order #${shown}. ${networkName} sent a one-time code to ${maskPhone(phone)}: read it to your rider, then approve the payment on your phone if asked. Never tell anyone your PIN, not even the rider.`
        : `Your rider sent a mobile money request of ${money(amount)} for order #${shown} to ${maskPhone(phone)} (${networkName}). Approve it in your phone's own prompt with your PIN. Never tell anyone your PIN, not even the rider.`,
      link: `/my-orders/${anchor._id}`,
    });
  }
  return result;
}

/**
 * The parts of `order`'s trip one request pays for: every part not paid yet, oldest first. Each must be with this
 * rider, on its way, with the customer's code checked; otherwise nothing is asked.
 * @throws 409 naming the part that holds it up.
 */
async function tripDue(order: OrderDocument, assignment: AssignmentDocument) {
  const { parts, missing } = await riderTrip(order, assignment, null);
  if (missing[0]) throw new HttpError(409, `${missing[0].vendorSnapshot?.name ?? "One seller"}'s part of this order (#${missing[0].number}) isn't with you. Call GreenFarm before you ask for payment.`);
  const due = parts.filter((part) => !part.order.isPaid);
  for (const part of due) {
    const reason = cannotChargeAtDoor(part.order, part.assignment);
    if (reason) throw new HttpError(409, `${reason} (#${part.order.number}).`);
  }
  if (!due.length) throw new HttpError(409, "This order is already paid");
  return due.map((part) => part.order);
}

/** The one-time code the customer's network sent them, typed by the rider. Only for a request waiting for one. */
export async function submitDoorCode(order: OrderDocument, code: string): Promise<DoorAnswer> {
  if (!settings) throw new HttpError(503, NOT_SET_UP);
  if (!/^\d{4,8}$/.test(code)) throw new HttpError(400, "Type the code the customer received: numbers only.");
  const open = await MomoPayment.findOne({ ...scopeOf(order._id, order.trip), state: "pending", via: "door" });
  if (!open || open.paystack?.status !== "send_otp") throw new HttpError(409, "No payment is waiting for a code. Check the payment, or send a new request.");
  const answer = await chargeCall("/charge/submit_otp", { otp: code, reference: open.reference });
  return afterCharge(open, answer.data, answer.said);
}

/**
 * What the rider's page shows about mobile money on this order (or its trip): the request waiting, if any, and the
 * tries left.
 */
export async function doorRequestFor(orderId: Id, trip: Id | null = null) {
  const [open, tries] = await Promise.all([
    MomoPayment.findOne({ ...scopeOf(orderId, trip), state: "pending" }).select("via phone network display paystack.status").lean(),
    MomoPayment.countDocuments({ ...scopeOf(orderId, trip), via: "door" }),
  ]);
  return {
    pending: Boolean(open),
    request: open ? { phone: open.phone ?? "", network: open.network ?? "", needsCode: open.paystack?.status === "send_otp", display: open.display ?? "" } : null,
    triesLeft: Math.max(0, DOOR_TRIES - tries),
  };
}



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
  if (attempt.trip && attempt.orders?.length) return recordTripPaystack(attempt, found, session);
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
 * recordPaystack for a trip's request: every part it was asked for is paid, each with its own total (the parts add up
 * to what Paystack confirmed) and its own reference (services/trips.ts paymentReference), then delivered together. The
 * customer gets one notice for the whole payment and each part's receipt; the rider one notice. If any part was paid or
 * cancelled meanwhile, no part takes the money: the office is told to refund all of it.
 */
async function recordTripPaystack(attempt: MomoPaymentDocument, found: PaystackTransaction, session: ClientSession) {
  const asked = attempt.orders ?? [];
  const parts = await Order.find({ _id: { $in: asked } }).sort({ _id: 1 }).session(session);
  const paidAt = found.paid_at ? new Date(found.paid_at) : new Date();
  const paystack = { status: found.status, id: found.id, channel: found.channel, paidAt };
  const settled = parts.find((part) => part.isPaid || part.status === "Cancelled");
  if (parts.length !== asked.length || settled) {
    attempt.set({ state: "paid-twice", paystack, note: settled?.isPaid ? `Order #${settled.number} was already paid` : "A part of the order was cancelled" });
    await attempt.save({ session });
    await notifyAdmin("systemAlerts", {
      title: "Mobile money to refund",
      message: `A mobile money payment of ${money(attempt.amount)} (Paystack reference ${attempt.reference}) arrived for orders ${parts.map((part) => `#${part.number}`).join(", ")}, but ${settled ? `#${settled.number} was already ${settled.isPaid ? "paid" : "cancelled"}` : "a part is missing"}. Refund it from the Paystack dashboard.`,
      link: `/admin/orders?q=${encodeURIComponent(attempt.number)}`,
    }, session);
    return;
  }
  for (const [index, part] of parts.entries()) {
    const partner = (part.deliveryPartner ?? attempt.partner) as Types.ObjectId | null;
    if (!partner) throw new Error(`Order ${part.number} has no rider for Paystack payment ${attempt.reference}`);
    part.set("payment", {
      method: "mobile-money", provider: "paystack", amount: roundMoney(part.total), reference: paymentReference(attempt.reference, index),
      at: paidAt, partner, itemsChecked: false,
      check: { state: "confirmed", note: `Paystack transaction ${found.id ?? ""} (one payment for orders ${parts.map((each) => `#${each.number}`).join(", ")})`.slice(0, 300), by: "Paystack", at: new Date() },
    });
    part.isPaid = true;
    part.paidAt = paidAt;
    await part.save({ session });
  }
  attempt.set({ state: "paid", paystack });
  await attempt.save({ session });
  const lead = parts[0]!;
  await notifyPayment(lead, session, "confirmed", { amount: attempt.amount, number: tripNumber(lead.parentOrderId) || String(lead.number) });
  let finished = true;
  for (const [index, part] of parts.entries()) finished = (await finishPaidDelivery(part, session, index > 0)) && finished;
  if (lead.deliveryPartner && lead.assignment)
    await createNotification({
      audience: "individual", recipient: String(lead.deliveryPartner), recipientAccount: "partner", type: "payment",
      title: finished ? `Orders ${parts.map((part) => `#${part.number}`).join(", ")} are paid and delivered` : `Orders ${parts.map((part) => `#${part.number}`).join(", ")} are paid`,
      message: finished
        ? `The customer paid ${money(attempt.amount)} by mobile money for every part. Do not take cash. Hand over all the items: the delivery is complete.`
        : `The customer paid ${money(attempt.amount)} by mobile money for every part. Do not take cash. Check the customer's code, then hand over all the items.`,
      link: `/delivery-partner/deliveries/${lead.assignment}`,
    }, session);
}

/**
 * Brings one payment up to date with Paystack and returns its state. Safe to call any number of times, from Paystack's
 * notice or from a "Check payment" tap: once paid, nothing changes again.
 * - Paystack says success with the right amount and currency: the order is paid (recordPaystack).
 * - Success with anything else: marked "problem" and the office is told; the order stays unpaid.
 * - Failed or reversed, or not approved in time (a door request: 10 minutes; an order-page payment: 15): marked
 *   failed, and the rider can take cash.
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
  const age = now.getTime() - attempt.createdAt.getTime();
  const unfinished = attempt.via === "door"
    ? age >= DOOR_PROMPT_MS
    : ["abandoned", "missing"].includes(status) && age >= UNFINISHED_AFTER_MS;
  if (["failed", "reversed"].includes(status) || unfinished) {
    await MomoPayment.updateOne(
      { _id: attempt._id, state: "pending" },
      {
        state: "failed",
        paystack: { status },
        note: unfinished
          ? attempt.via === "door" ? "Not approved within 10 minutes" : "Not finished on Paystack within 15 minutes"
          : `Paystack: ${status}`,
      },
    );
    return "failed";
  }
  // A request waiting for its one-time code keeps saying so while Paystack reports it as merely going on.
  const stillCode = attempt.paystack?.status === "send_otp" && ["ongoing", "pending"].includes(status);
  if (found && attempt.paystack?.status !== status && !stillCode)
    await MomoPayment.updateOne(
      { _id: attempt._id },
      { "paystack.status": status },
    );
  return "pending";
}

/** The open payment or request for this order (or its trip), brought up to date with Paystack. Null when there is none. */
export async function settleOpenPayment(orderId: Id, trip: Id | null = null) {
  const open = await MomoPayment.findOne({ ...scopeOf(orderId, trip), state: "pending" })
    .select("reference")
    .lean();
  return open ? settlePayment(open.reference) : null;
}

/**
 * The rider cancels the waiting request (the customer will pay cash, or the number was wrong), unless Paystack already
 * has the money (then it is recorded instead). Money approved later still arrives: it is recorded if the order is
 * unpaid, or flagged for a refund if it was paid in cash meanwhile (recordPaystack).
 * @returns the state afterwards: "cancelled", "paid", "failed" or "none" when nothing was waiting.
 */
export async function cancelDoorRequest(order: OrderDocument) {
  const state = await settleOpenPayment(order._id, order.trip);
  if (state !== "pending") return state ?? "none";
  const closed = await MomoPayment.findOneAndUpdate({ ...scopeOf(order._id, order.trip), state: "pending" }, { state: "cancelled", note: "The rider cancelled the request" });
  return closed ? "cancelled" : "none";
}
