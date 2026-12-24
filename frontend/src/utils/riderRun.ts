/**
 * The rider's run: their open deliveries as stops, in the order to work them. Module: utils. No requests; used by the
 * rider's dashboard (pages/delivery/DeliveryDashboard.tsx) and the delivery buttons (components/Delivery/DeliveryCard.tsx).
 *
 * A stop is one customer's door. Several sellers' parts of one checkout are separate deliveries on the server, but the
 * rider brings them together with one code and one payment (backend/services/trips.ts), so here they are one stop.
 * - groupStops: the deliveries as stops, the most urgent first.
 * - planRun: the stop to work on now, the accepted ones after it, and the new ones waiting for a yes or no.
 * - stopTask: what the rider does next at a stop (collect from a seller, set off, or hand over).
 * - routePlaces: every address of a stop, the pickups first and the customer last.
 * - partHoldingUp: why a collected part can't leave yet (another part isn't with the rider), or "".
 * - moneyAtDoor: what to collect at the door for the whole stop.
 * - whenWords: a time as people say it, with the date when it wasn't today.
 */
import type { PartnerDelivery } from "../frontApisRoute/delivery.ts";
import type { DeliveryStatus, PickupPoint } from "../types/index.ts";
import { addressWords } from "./delivery.ts";
import { tripDue } from "./doorPayment.ts";

/** A part of the customer's order that isn't with this rider: nobody has it yet, or someone else does. */
export interface MissingPart { _id: string; number: string; seller: string }
export interface Stop {
  id: string;
  /** The rider's own deliveries for this door, in the order's own order. Never empty. */
  parts: PartnerDelivery[];
  /** The part that is furthest behind: its button moves the whole stop forward. */
  next: PartnerDelivery;
  missing: MissingPart[];
}

const STEP: Partial<Record<DeliveryStatus, number>> = { Assigned: 0, Accepted: 1, "Picked Up": 2, "On The Way": 3 };
const stepOf = (delivery: PartnerDelivery) => STEP[delivery.status] ?? 0;
/** The parts of the customer's order still to be delivered; [] when the order travels alone. */
const openTripParts = (delivery: PartnerDelivery) => {
  const parts = delivery.order?.trip?.parts ?? [];
  return parts.length > 1 ? parts.filter((part) => part.status !== "Cancelled" && part.status !== "Delivered") : [];
};

export function groupStops(deliveries: PartnerDelivery[]): Stop[] {
  const groups = new Map<string, PartnerDelivery[]>();
  for (const delivery of deliveries) {
    // Every part of a trip lists the same parts, so its first one names the stop.
    const parts = delivery.order?.trip?.parts ?? [];
    const key = parts.length > 1 ? parts[0]!._id : delivery._id;
    groups.set(key, [...(groups.get(key) ?? []), delivery]);
  }
  const stops = [...groups].map(([id, found]): Stop => {
    const open = openTripParts(found[0]!);
    const place = (delivery: PartnerDelivery) => open.findIndex((part) => part._id === delivery.order?._id);
    const parts = [...found].sort((a, b) => place(a) - place(b));
    const next = parts.reduce((behind, part) => (stepOf(part) < stepOf(behind) ? part : behind));
    const missing = open.filter((part) => !found.some((delivery) => delivery.order?._id === part._id)).map(({ _id, number, seller }) => ({ _id, number, seller }));
    return { id, parts, next, missing };
  });
  // The stop furthest along first (goods already on the bike), then the one given to the rider first.
  const furthest = (stop: Stop) => Math.max(...stop.parts.map(stepOf));
  const since = (stop: Stop) => stop.parts.map((part) => part.assignedAt).sort()[0]!;
  return stops.sort((a, b) => furthest(b) - furthest(a) || since(a).localeCompare(since(b)));
}

export function planRun(deliveries: PartnerDelivery[]) {
  const stops = groupStops(deliveries);
  const isNew = (stop: Stop) => stop.parts.every((part) => part.status === "Assigned");
  const [current = null, ...later] = stops.filter((stop) => !isNew(stop));
  return { current, later, fresh: stops.filter(isNew) };
}

/** Who a delivery is collected from. GreenFarm's own goods have no pickup point. */
export const sellerOf = (delivery: PartnerDelivery) =>
  delivery.order?.trip?.parts.find((part) => part._id === delivery.order?._id)?.seller ?? delivery.order?.pickup?.name ?? "GreenFarm";
export const customerOf = (stop: Stop) => stop.next.order?.recipient.name || "the customer";
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";
/** When a delivery reached a step, or null: its history keeps every step with its time. */
export const reachedAt = (delivery: PartnerDelivery, status: DeliveryStatus) =>
  delivery.history.filter((entry) => entry.status === status).at(-1)?.at ?? null;
const dayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" });
const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" });
/** "at 16:04" today, "on 23 Dec at 16:04" for another day, so yesterday's work never reads as today's. */
export function whenWords(value: string, now = new Date()) {
  const at = new Date(value), day = dayFormat.format(at);
  return `${day === dayFormat.format(now) ? "" : `on ${day} `}at ${clockFormat.format(at)}`;
}
export const itemsIn = (stop: Stop) => stop.parts.flatMap((part) => part.order?.items ?? []);

export interface StopTask {
  kind: "accept" | "collect" | "set-off" | "hand-over";
  title: string;
  /** Where to go for it: a seller's pickup point, or null when that is the customer's address or GreenFarm. */
  pickup: PickupPoint | null;
}
export function stopTask(stop: Stop): StopTask {
  const { next } = stop;
  if (next.status === "Assigned") return { kind: "accept", title: `Accept ${sellerOf(next)}'s part`, pickup: next.order?.pickup ?? null };
  if (next.status === "Accepted") return { kind: "collect", title: `Collect from ${sellerOf(next)}`, pickup: next.order?.pickup ?? null };
  if (next.status === "Picked Up") return { kind: "set-off", title: `Take it to ${customerOf(stop)}`, pickup: null };
  return { kind: "hand-over", title: `Deliver to ${customerOf(stop)}`, pickup: null };
}

export interface RoutePlace {
  id: string;
  kind: "Pickup" | "Drop-off";
  /** The seller or the customer. */
  name: string;
  /** "" when it isn't known. */
  address: string;
  gps: string;
  /** The seller's pickup directions, or the customer's landmark. */
  hint: string;
  /** Collected already. */
  done: boolean;
}
/** The addresses of a stop in the order to go. GreenFarm's own goods are collected at the store. */
export function routePlaces(stop: Stop, storeAddress: string): RoutePlace[] {
  const pickups = stop.parts.map((part): RoutePlace => {
    const point = part.order?.pickup, name = sellerOf(part);
    return {
      id: part._id, kind: "Pickup", name, gps: point?.digitalAddress ?? "", hint: point?.directions ?? "", done: stepOf(part) >= 2,
      address: point ? addressWords({ ...point, line1: point.address }) : name === "GreenFarm" ? storeAddress : "",
    };
  });
  const home = stop.next.order?.address;
  return [...pickups, {
    id: stop.id, kind: "Drop-off", name: customerOf(stop), done: false,
    address: home ? addressWords(home) : "", gps: home?.digitalAddress ?? "", hint: home?.landmark ?? "",
  }];
}

/**
 * Why a collected delivery can't set off yet, or "": every part of the customer's order must be with the rider first.
 * The server refuses it too (controllers/deliveryController.ts advance); this says so before the tap.
 */
export function partHoldingUp(delivery: PartnerDelivery) {
  if (delivery.status !== "Picked Up") return "";
  const behind = openTripParts(delivery).find((part) => part._id !== delivery.order?._id && part.deliveryStatus !== "Picked Up" && part.deliveryStatus !== "On The Way");
  if (!behind) return "";
  return behind.deliveryStatus === "Accepted"
    ? `Collect ${behind.seller}'s part (#${behind.number}) first. Then you can start the delivery.`
    : `${behind.seller}'s part (#${behind.number}) isn't with you yet. Call GreenFarm before you go on.`;
}

/** The money at the door for the whole stop: 0 when everything is paid. */
export function moneyAtDoor(stop: Stop) {
  const unpaid = stop.parts.find((part) => part.order && !part.order.isPaid)?.order;
  return unpaid ? tripDue(unpaid.total, unpaid.trip) : 0;
}

/** The orders of a delivery as people say them: "order #A1", or "orders #A1 and #B2" for a trip declined or failed as one. */
export function orderWords(delivery: PartnerDelivery) {
  const numbers = openTripParts(delivery).map((part) => `#${part.number}`);
  if (numbers.length < 2) return `order #${delivery.order?.number ?? ""}`;
  return `orders ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`;
}
