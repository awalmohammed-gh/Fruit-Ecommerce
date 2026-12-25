/**
 * The rules of the admin delivery pages: what the address of Delivery Assignments means, what a row and an event say,
 * which rider is suggested for which order, and what state a rider is in. Module: pages/admin/lib. Pure functions, no
 * requests. Used by AdminDeliveryAssignments, AdminDeliveryPartners, AdminDeliveryApplications and pages/admin/delivery.
 * Tests: frontend/tests/delivery-page.test.ts.
 */
import type { ApplicationDetail, ApplicationStatus, Assignment, DeliveryCounts, DeliveryEvent, PartnerRow, WaitingOrder } from "../../../frontApisRoute/delivery";
import type { DeliveryStatus, Order } from "../../../types";
import { DATES, PAGE_SIZES } from "./orderPage.ts";

// ---------- Delivery Assignments: tabs and filters ----------

export type DeliveryTab = keyof DeliveryCounts;
export const TABS: { value: DeliveryTab; label: string }[] = [
  { value: "waiting", label: "Needs a Rider" }, { value: "all", label: "All Deliveries" }, { value: "assigned", label: "Assigned" }, { value: "picked-up", label: "Picked Up" },
  { value: "on-the-way", label: "On The Way" }, { value: "delivered", label: "Delivered" }, { value: "issues", label: "Failed / Issues" },
];
/** Narrower lists inside a tab, shown as small buttons under it. */
export const INSIDE: Partial<Record<DeliveryTab, { value: DeliveryTab; label: string }[]>> = {
  all: [{ value: "all", label: "Every delivery" }, { value: "open", label: "With a rider now" }, { value: "closed", label: "Reassigned or cancelled" }],
  issues: [{ value: "issues", label: "Still to solve" }, { value: "failed", label: "Every failed attempt" }],
};
/** The tab a list belongs to: "With a rider now" is part of All Deliveries. */
export const tabOf = (view: DeliveryTab): DeliveryTab =>
  (Object.keys(INSIDE) as DeliveryTab[]).find((tab) => INSIDE[tab]!.some(({ value }) => value === view)) ?? view;
/** Lists of orders without a rider; every other one is a list of deliveries. */
export const isWaiting = (view: DeliveryTab) => view === "waiting" || view === "issues";

export const PAYMENTS = [{ value: "", label: "All Payment" }, { value: "collect", label: "To collect" }, { value: "paid", label: "Paid" }];
export const PLACED = [{ value: "", label: "Any date" }, ...DATES.slice(1)];
const VIEWS = new Set<string>([...TABS, ...Object.values(INSIDE).flat()].map(({ value }) => value));
const oneOf = (value: string | null, options: { value: string }[]) => options.find((option) => option.value === value)?.value ?? "";

/** The page's filters, read from the address, so a filtered list can be linked to. A value nobody offers is ignored. */
export function filtersFrom(params: URLSearchParams, pageSize: number, areas: readonly string[]) {
  const view = params.get("status") ?? "", vendor = params.get("vendor") ?? "", area = params.get("area") ?? "", rows = Number(params.get("rows"));
  return {
    view: (VIEWS.has(view) ? view : "waiting") as DeliveryTab,
    q: params.get("q") ?? "",
    vendor: /^[0-9a-f]{24}$/.test(vendor) ? vendor : "",
    area: areas.includes(area) ? area : "",
    payment: oneOf(params.get("payment"), PAYMENTS) as "collect" | "paid" | "",
    days: oneOf(params.get("days"), PLACED),
    page: Math.max(1, Math.floor(Number(params.get("page"))) || 1),
    limit: PAGE_SIZES.includes(rows) ? rows : pageSize,
  };
}

// ---------- What a row says ----------

type Look = "waiting" | "working" | "moving" | "done" | "stopped" | "plain";
export const failedBefore = ({ deliveryStatus }: Pick<Order, "deliveryStatus">) => deliveryStatus === "Failed Delivery" || deliveryStatus === "Declined";
/** Where an order without a rider stands. */
export function waitingState(order: Pick<Order, "deliveryStatus" | "fulfilment" | "status">): { label: string; look: Look } {
  if (order.fulfilment === "pickup") return { label: "Customer's rider", look: "moving" };
  if (order.deliveryStatus === "Failed Delivery") return { label: "Failed Delivery", look: "stopped" };
  if (order.deliveryStatus === "Declined") return { label: "Rider declined", look: "stopped" };
  return order.status === "Packed" ? { label: "Ready for Pickup", look: "working" } : { label: "Being packed", look: "waiting" };
}
export const DELIVERY_LOOK: Record<DeliveryStatus, Look> = {
  Assigned: "waiting", Accepted: "working", "Picked Up": "moving", "On The Way": "moving", Delivered: "done", "Failed Delivery": "stopped", Declined: "stopped", Reassigned: "plain", Cancelled: "plain",
};
/** Whether the rider still has to take money at the door, or how it was paid. */
export function paymentNote({ isPaid, payment }: { isPaid: boolean; payment?: { method: string } | null }) {
  return isPaid ? { label: payment?.method === "cash" ? "Paid in cash" : payment ? "Paid by MoMo" : "Paid", paid: true } : { label: "Collect at door", paid: false };
}
/** A delivery can go to another rider while it is still with one. */
export const canReassign = (row: Pick<Assignment, "active" | "order">) => row.active && !!row.order && row.order.status !== "Delivered" && row.order.status !== "Cancelled";

// ---------- Recent activity ----------

const EVENT: Record<DeliveryEvent["kind"], { verb: string; look: "good" | "moving" | "bad" | "quiet" }> = {
  Ready: { verb: "packed", look: "moving" }, Assigned: { verb: "assigned", look: "good" }, Accepted: { verb: "accepted", look: "good" }, "Picked Up": { verb: "picked up", look: "moving" },
  "On The Way": { verb: "is on the way", look: "moving" }, Delivered: { verb: "delivered", look: "good" }, "Failed Delivery": { verb: "failed", look: "bad" }, Declined: { verb: "declined", look: "bad" },
  Reassigned: { verb: "taken back", look: "quiet" }, Cancelled: { verb: "cancelled", look: "quiet" },
};
/** An event in words: "Order #A1 failed", "Kwame: customer unreachable". */
export function eventText({ kind, rider, note }: Pick<DeliveryEvent, "kind" | "rider" | "note">) {
  const detail = kind === "Ready" ? "Ready for a rider" : kind === "Assigned" ? `To rider: ${rider}` : kind === "Reassigned" ? `From ${rider}, for another rider` : note ? `${rider}: ${note}` : `By ${rider}`;
  return { ...EVENT[kind], detail };
}

// ---------- Giving several orders to riders ----------

/** Orders that go to one rider together: one order, or the parts of one checkout from several sellers. */
export interface Load { key: string; orders: WaitingOrder[]; area: string; city: string }
type Rider = Pick<PartnerRow, "_id" | "region" | "city" | "activeDeliveries" | "atCashLimit">;

/** The orders a rider can be given, as loads. Orders the customer's own rider collects are left out. */
export function loadsOf(orders: WaitingOrder[]): Load[] {
  const loads = new Map<string, Load>();
  for (const order of orders) {
    if (order.fulfilment === "pickup") continue;
    const key = order.trip ?? order._id, load = loads.get(key);
    if (load) load.orders.push(order);
    else loads.set(key, { key, orders: [order], area: order.shippingAddress.region, city: order.shippingAddress.city });
  }
  return [...loads.values()];
}

/**
 * A rider for each load: someone who lives in the area it goes to, with the fewest orders (counting what is suggested
 * here), and of those one in the same town. Riders who must hand in cash first, and the rider who last failed the same
 * order, are never suggested. A load nobody fits is left out, for the office to decide.
 */
export function suggestRiders(loads: Load[], riders: Rider[]) {
  const carrying = new Map(riders.map((rider) => [rider._id, rider.activeDeliveries])), chosen: Record<string, string> = {};
  for (const load of loads) {
    const failed = new Set(load.orders.map((order) => order.lastAttempt?.riderId));
    const [best] = riders.filter((rider) => rider.region === load.area && !rider.atCashLimit && !failed.has(rider._id))
      .sort((a, b) => carrying.get(a._id)! - carrying.get(b._id)! || Number(b.city === load.city) - Number(a.city === load.city));
    if (!best) continue;
    chosen[load.key] = best._id;
    carrying.set(best._id, carrying.get(best._id)! + load.orders.length);
  }
  return chosen;
}

// ---------- Delivery Partners ----------

export type RiderState = "free" | "carrying" | "cash" | "invited" | "suspended";
export const RIDER_STATE: Record<RiderState, string> = { free: "Free now", carrying: "Carrying orders", cash: "Must hand in cash", invited: "Not signed up yet", suspended: "Suspended" };
/** What a rider is doing. Holding too much cash comes before the rest, because it stops new orders. */
export function riderState(rider: Pick<PartnerRow, "applicationStatus" | "accountActivated" | "atCashLimit" | "activeDeliveries">): RiderState {
  if (rider.applicationStatus === "Suspended") return "suspended";
  if (!rider.accountActivated) return "invited";
  return rider.atCashLimit ? "cash" : rider.activeDeliveries ? "carrying" : "free";
}
export const canTakeOrders = (rider: Parameters<typeof riderState>[0]) => ["free", "carrying", "cash"].includes(riderState(rider));

/** How many of a rider's finished deliveries reached the customer, as a whole percentage; null before the first. */
export function successRate({ completedDeliveries: done, failedDeliveries: failed }: Pick<PartnerRow, "completedDeliveries" | "failedDeliveries">) {
  return done + failed ? Math.round((done / (done + failed)) * 100) : null;
}

export const SORTS = [{ value: "", label: "Name" }, { value: "delivered", label: "Most delivered" }, { value: "carrying", label: "Carrying most" }, { value: "newest", label: "Newest" }];
export interface RiderFilters { q: string; state: string; area: string; transport: string; sort: string }
/** The riders that fit the search and the filters, in the chosen order. The server sends them by name. */
export function findRiders(riders: PartnerRow[], { q, state, area, transport, sort }: RiderFilters) {
  const text = q.trim().toLowerCase(), digits = q.replace(/\D/g, "").replace(/^0/, "");
  const found = riders.filter((rider) => (!state || riderState(rider) === state) && (!area || rider.region === area) && (!transport || rider.transportType === transport)
    && (!text || [rider.fullName, rider.email, rider.city].some((value) => value.toLowerCase().includes(text)) || (digits.length > 3 && rider.phone.replace(/\D/g, "").includes(digits))));
  if (sort === "delivered") found.sort((a, b) => b.completedDeliveries - a.completedDeliveries);
  if (sort === "carrying") found.sort((a, b) => b.activeDeliveries - a.activeDeliveries);
  if (sort === "newest") found.sort((a, b) => (b.approvedAt ?? "").localeCompare(a.approvedAt ?? ""));
  return found;
}

/** Regions that have orders waiting or riders: the ones with orders and nobody to bring them first. */
export function areasInUse<Area extends { waiting: number; riders: number }>(areas: Area[]) {
  const rank = ({ waiting, riders }: Area) => (waiting && !riders ? 2 : waiting ? 1 : 0);
  return areas.filter(({ waiting, riders }) => waiting || riders).sort((a, b) => rank(b) - rank(a) || b.waiting - a.waiting || b.riders - a.riders);
}

// ---------- Delivery Applications ----------

/** Days a person has been waiting for an answer; an answer after more than three days is late. */
export const daysWaiting = (createdAt: string, now = Date.now()) => Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 86_400_000));
export const isLate = (row: { applicationStatus: ApplicationStatus; createdAt: string }, now = Date.now()) => row.applicationStatus === "Pending" && daysWaiting(row.createdAt, now) > 3;

const MOTOR = new Set(["motorbike", "car", "van"]);
/**
 * What to look at before answering an application: each point is fine, or needs a call to the applicant. The office
 * still decides; nothing here approves or refuses anybody.
 */
export function applicationChecks(row: Pick<ApplicationDetail, "dateOfBirth" | "transportType" | "licenseNumber" | "vehicleRegistration" | "digitalAddress" | "region">, need: { waiting: number; riders: number } | undefined, now = new Date()) {
  const born = new Date(row.dateOfBirth), birthday = new Date(born);
  birthday.setFullYear(born.getFullYear() + 18);
  const motor = MOTOR.has(row.transportType);
  return [
    birthday <= now ? { fine: true, text: "18 or older" } : { fine: false, text: "Younger than 18" },
    ...(motor ? [row.licenseNumber ? { fine: true, text: "Driver's licence given" } : { fine: false, text: "No driver's licence given" },
      row.vehicleRegistration ? { fine: true, text: "Vehicle registration given" } : { fine: false, text: "No vehicle registration given" }] : []),
    row.digitalAddress ? { fine: true, text: "GhanaPost address given" } : { fine: false, text: "No GhanaPost address given" },
    ...(need ? [need.riders ? { fine: true, text: `${need.riders === 1 ? "1 rider lives" : `${need.riders} riders live`} in ${row.region} already` }
      : { fine: true, text: need.waiting ? `Nobody delivers in ${row.region} yet, and ${need.waiting === 1 ? "1 order waits" : `${need.waiting} orders wait`} there` : `Nobody delivers in ${row.region} yet` }] : []),
  ];
}

/** "KA" for Kwame Asante. */
export const initials = (name: string) => name.trim().split(/\s+/).filter((_, index, all) => index === 0 || index === all.length - 1).map((word) => word.charAt(0).toUpperCase()).join("");
