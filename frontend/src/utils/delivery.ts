/**
 * Delivery helpers shared by the delivery partner portal, the customer's order pages and the admin delivery screens.
 * Module: utils. Status labels and colours (orderStatusLabel shows "Collected" for an order the customer's own rider
 * picked up), transport, ID and availability labels, the rule for vehicle papers (isMotorised), each status's next
 * action (NEXT_ACTION), finished statuses, and the order in which a rider should handle their deliveries.
 */
import type { DeliveryStatus, Order, TransportType } from "../types";
import type { ApplicationStatus, Availability, IdType } from "../frontApisRoute/delivery";

/** The order's status as people read it: an order the customer's own rider collected is "Collected", not "Delivered". */
export const orderStatusLabel = (order: Pick<Order, "status" | "fulfilment">) =>
  order.fulfilment === "pickup" && order.status === "Delivered" ? "Collected" : order.status;

// Labels shared by the application form, the partner portal and the admin delivery screens.
export const TRANSPORT_LABEL: Record<TransportType, string> = { motorbike: "Motorbike", bicycle: "Bicycle", car: "Car", van: "Van", other: "Other" };
export const ID_LABEL: Record<IdType, string> = { "ghana-card": "Ghana Card", passport: "Passport", "voter-id": "Voter ID", "drivers-license": "Driver's licence" };
export const AVAILABILITY_LABEL: Record<Availability, string> = {
  "full-time": "Full-time", weekdays: "Weekdays", weekends: "Weekends", evenings: "Evenings", flexible: "Flexible / on call",
};
// Same rule as the API: motorised transport needs a registration and a licence.
export const isMotorised = (transport: string) => transport === "motorbike" || transport === "car" || transport === "van";

// The one action that moves each open delivery forward.
export const NEXT_ACTION: Partial<Record<DeliveryStatus, { label: string; next: "Accepted" | "Picked Up" | "On The Way" | "Delivered" }>> = {
  Assigned: { label: "Accept Delivery", next: "Accepted" },
  Accepted: { label: "Picked Up", next: "Picked Up" },
  "Picked Up": { label: "Start Delivery", next: "On The Way" },
  "On The Way": { label: "Delivered", next: "Delivered" },
};
export const FINISHED_STATUSES: DeliveryStatus[] = ["Delivered", "Failed Delivery", "Declined", "Reassigned", "Cancelled"];

// Storefront (Tailwind) colours for delivery and application statuses.
// Few colours on purpose: waiting (amber), moving (GreenFarm orange), done (green), problem (red), closed (grey).
export const deliveryStatusClass: Record<DeliveryStatus, string> = {
  Assigned: "bg-amber-50 text-amber-800 ring-amber-200",
  Accepted: "bg-orange-50 text-app-orange-dark ring-orange-200",
  "Picked Up": "bg-orange-50 text-app-orange-dark ring-orange-200",
  "On The Way": "bg-orange-50 text-app-orange-dark ring-orange-200",
  Delivered: "bg-green-50 text-green-700 ring-green-200",
  "Failed Delivery": "bg-red-50 text-red-700 ring-red-200",
  Declined: "bg-red-50 text-red-700 ring-red-200",
  Reassigned: "bg-zinc-100 text-zinc-600 ring-zinc-200",
  Cancelled: "bg-zinc-100 text-zinc-600 ring-zinc-200",
};
// Shorter names on badges, in sentence case like the rest of the workspace ("On the way", "Picked up").
export const deliveryStatusLabel = (status: DeliveryStatus) =>
  status === "Failed Delivery" ? "Failed" : status === "On The Way" ? "On the way" : status === "Picked Up" ? "Picked up" : status;

/**
 * The colour family of a delivery status in the driver workspace, the same on every page: waiting for the rider
 * (amber), moving (GreenFarm orange), done (green), a problem (red) or closed (grey).
 */
export type DeliveryTone = "waiting" | "moving" | "done" | "problem" | "closed";
export const deliveryTone = (status: DeliveryStatus): DeliveryTone =>
  status === "Assigned" ? "waiting"
    : status === "Accepted" || status === "Picked Up" || status === "On The Way" ? "moving"
      : status === "Delivered" ? "done"
        : status === "Failed Delivery" || status === "Declined" ? "problem" : "closed";

// Which delivery to handle first: the one already on the road, then picked up, then accepted, then new ones (oldest first).
const URGENCY: Partial<Record<DeliveryStatus, number>> = { "On The Way": 0, "Picked Up": 1, Accepted: 2, Assigned: 3 };
export const byUrgency = <T extends { status: DeliveryStatus; assignedAt: string }>(a: T, b: T) =>
  (URGENCY[a.status] ?? 9) - (URGENCY[b.status] ?? 9) || a.assignedAt.localeCompare(b.assignedAt);
export const applicationStatusClass: Record<ApplicationStatus, string> = {
  Pending: "bg-amber-50 text-amber-800 ring-amber-200",
  Approved: "bg-green-50 text-green-700 ring-green-200",
  Rejected: "bg-zinc-100 text-zinc-700 ring-zinc-200",
  Suspended: "bg-red-50 text-red-700 ring-red-200",
};

export const ageFrom = (dateOfBirth: string) => {
  const born = new Date(dateOfBirth);
  const now = new Date();
  return now.getUTCFullYear() - born.getUTCFullYear() - (now < new Date(Date.UTC(now.getUTCFullYear(), born.getUTCMonth(), born.getUTCDate())) ? 1 : 0);
};
export const time = (value: string) => new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const shortDate = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const cedis = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/**
 * An address as Google Maps is asked for it. The GhanaPost GPS code stays out: Google reads its numbers as a house number
 * ("GA-183-8164, Oxford Street" becomes 183 Oxford Street) and shows the wrong place.
 */
const forMaps = (address: string) => encodeURIComponent(/\bghana$/i.test(address) ? address : `${address}, Ghana`);
export const addressWords = (address: { line1: string; line2?: string; city: string; region: string }) =>
  [address.line1, address.line2, address.city, address.region].filter(Boolean).join(", ");

/** Google Maps directions from where the rider is, through each address in order, to the last one. */
export function routeDirections(addresses: string[]) {
  const stops = addresses.slice(0, -1).map(forMaps).join("%7C");
  return `https://www.google.com/maps/dir/?api=1&destination=${forMaps(addresses.at(-1) ?? "")}${stops && `&waypoints=${stops}`}`;
}

/** A Google map to show inside a page: the road through the addresses in order, or one place when there is only one. */
export function routeMap(addresses: string[]) {
  const [from = "", ...rest] = addresses.map(forMaps);
  return `https://maps.google.com/maps?${rest.length ? `saddr=${from}&daddr=${rest.join("+to:")}` : `q=${from}`}&output=embed`;
}
export interface Position { lat: number; lng: number }
/** The same map from where someone is now to an address, or the address alone when that isn't known. */
export function roadMap(address: string, from: Position | null) {
  return from ? `https://maps.google.com/maps?saddr=${from.lat.toFixed(5)},${from.lng.toFixed(5)}&daddr=${forMaps(address)}&output=embed` : routeMap([address]);
}
/** The rider's phone sends its position every 15 seconds. After this long without one, the customer is told. */
const QUIET_AFTER = 3 * 60_000;
export const riderQuiet = (updatedAt: string, now = Date.now()) => now - new Date(updatedAt).getTime() > QUIET_AFTER;
