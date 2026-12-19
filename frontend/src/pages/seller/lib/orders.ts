/**
 * Seller order helpers (Phase 9): the stage tabs, the fulfilment actions a seller may take at each status, and the
 * delivery progress steps for the order page. Module: pages/seller/lib. Pure, no React; tested in
 * tests/seller-navigation.test.ts. Used by SellerOrders, SellerOrderDetail and SellerOrderActions.
 * These mirror the server's rules (vendorOrdersController transitions) for display; the server enforces them.
 * Vendor checkout: sellers see the "Packed" status as "Ready for pickup" (a GreenFarm rider collects it next). The
 * status itself is unchanged, so the server, admin and delivery screens keep using "Packed".
 */
import type { SellerOrderAction, SellerOrderStage } from "../../../frontApisRoute/vendors";

export const ORDER_STAGES: { value: SellerOrderStage; label: string }[] = [
  { value: "all", label: "All" },
  { value: "needs-action", label: "To confirm or prepare" },
  { value: "in-progress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export function stageFromParam(value: string | null): SellerOrderStage {
  return ORDER_STAGES.some(stage => stage.value === value) ? (value as SellerOrderStage) : "all";
}

/** What the seller can do next: confirm a new order, pack a confirmed one, or cancel before a rider has it. */
export function sellerActions(status: string): SellerOrderAction[] {
  if (status === "Order Placed") return ["Confirmed", "Cancelled"];
  if (status === "Confirmed") return ["Packed", "Cancelled"];
  if (status === "Packed") return ["Cancelled"];
  return [];
}

export const actionLabel: Record<SellerOrderAction, string> = { Confirmed: "Confirm order", Packed: "Mark ready for pickup", Cancelled: "Cancel order" };

/** An order status in a seller's words: "Packed" is "Ready for pickup"; every other status reads as it is. */
export const sellerStatusLabel = (status: string) => status === "Packed" ? "Ready for pickup" : status;

export interface ProgressStep { label: string; state: "done" | "current" | "upcoming" }

/**
 * The order's way from placed to delivered, for the progress bar. A cancelled order shows the steps it reached and
 * then "Cancelled"; a pickup order ends with "Collected" instead of the rider steps.
 */
export function progressSteps(status: string, fulfilment: "delivery" | "pickup", reached: string[]): ProgressStep[] {
  const steps = fulfilment === "pickup"
    ? [["Order Placed", "Placed"], ["Confirmed", "Confirmed"], ["Packed", "Ready for pickup"], ["Delivered", "Collected"]]
    : [["Order Placed", "Placed"], ["Confirmed", "Confirmed"], ["Packed", "Ready for pickup"], ["Out for Delivery", "With the rider"], ["Delivered", "Delivered"]];
  const order = ["Order Placed", "Confirmed", "Packed", "Assigned", "Out for Delivery", "Delivered"];
  if (status === "Cancelled") {
    const done = steps.filter(([key]) => reached.includes(key!) || (key === "Out for Delivery" && reached.includes("Assigned")));
    return [...done.map(([, label]) => ({ label: label!, state: "done" as const })), { label: "Cancelled", state: "current" }];
  }
  const position = order.indexOf(status === "Assigned" ? "Out for Delivery" : status);
  return steps.map(([key, label]) => {
    const index = order.indexOf(key!);
    return { label: label!, state: index < position || status === "Delivered" ? "done" : index === position ? "current" : "upcoming" };
  });
}
