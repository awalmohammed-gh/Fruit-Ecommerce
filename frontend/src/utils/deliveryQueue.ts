/**
 * The rider's Deliveries page (pages/delivery/DeliveryList.tsx): which deliveries are listed and in what order.
 * Module: utils. No requests.
 * - QUEUE_VIEWS: the lists, by the word after ?show= in the address ("" is every open delivery).
 * - viewFrom: the list an address asks for; an unknown word opens every open delivery.
 * - inQueue: the open deliveries of a list that match the search, in the chosen order.
 * - itemCount: how many things to carry, not how many different products.
 */
import type { PartnerDelivery } from "../frontApisRoute/delivery.ts";
import { byUrgency } from "./delivery.ts";
import { tripDue } from "./doorPayment.ts";

export const QUEUE_VIEWS = ["", "to-accept", "in-progress", "completed"] as const;
export type QueueView = (typeof QUEUE_VIEWS)[number];
export const viewFrom = (show: string | null): QueueView => QUEUE_VIEWS.find((view) => view === show) ?? "";

export const QUEUE_ORDERS = [
  { key: "urgent", label: "Most urgent" },
  { key: "newest", label: "Newest" },
  { key: "amount", label: "Highest amount" },
] as const;
export type QueueOrder = (typeof QUEUE_ORDERS)[number]["key"];

/** What the customer still pays at the door for this delivery (once for a whole trip); 0 when it is paid. */
export const toCollect = ({ order }: PartnerDelivery) => (order && !order.isPaid ? tripDue(order.total, order.trip) : 0);

const compare: Record<QueueOrder, (a: PartnerDelivery, b: PartnerDelivery) => number> = {
  urgent: byUrgency,
  newest: (a, b) => b.assignedAt.localeCompare(a.assignedAt),
  amount: (a, b) => toCollect(b) - toCollect(a) || byUrgency(a, b),
};

/** The search as typed, ready to compare: "#A1B2 " finds order A1B2. */
export const cleanSearch = (text: string) => text.trim().replace(/^#/, "").trim();

export function inQueue(deliveries: PartnerDelivery[], view: QueueView, search: string, order: QueueOrder) {
  const words = cleanSearch(search).toLowerCase();
  return deliveries
    .filter(({ status }) => view === "" || (status === "Assigned") === (view === "to-accept"))
    .filter((delivery) => !words || [delivery.order?.number, delivery.order?.recipient.name].some((text) => text?.toLowerCase().includes(words)))
    .sort(compare[order]);
}

export const itemCount = (delivery: PartnerDelivery) => delivery.order?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
