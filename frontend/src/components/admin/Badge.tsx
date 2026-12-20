/**
 * Badge and the status badges (shared component: status indicators) for the admin, seller workspace and delivery
 * admin pages. Module: components/admin.
 *
 * Badge draws a coloured pill for a Tone (success, warning, danger, info, neutral, deal). OrderStatusBadge,
 * PaymentBadge, StockBadge, ActiveBadge, DeliveryStatusBadge and ApplicationStatusBadge map one kind of status to its
 * tone and label, so a status looks the same on every screen. Colour is never the only cue: each has its text.
 * Pre-orders: StockBadge says "Pre-order" or "Unavailable" for an option that isn't sold from stock, and PreorderBadge shows
 * where a pre-order stands.
 */
import type { ReactNode } from "react";
import { activeOptions, soldFromStock, type Sold } from "../../utils/sellingOptions";
import { orderStage, STAGE_LABEL, type OrderStage } from "../../pages/admin/lib/orders";
import { stockLabel, stockState } from "../../pages/admin/lib/stock";
import type { Availability, DeliveryStatus } from "../../types";
import type { PreorderOption } from "../../frontApisRoute/preorders";
import type { ApplicationStatus } from "../../frontApisRoute/delivery";
import ui from "./ui.module.css";

export type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "deal";
const toneClass: Record<Tone, string> = {
  success: ui.toneSuccess, warning: ui.toneWarning, danger: ui.toneDanger,
  info: ui.toneInfo, neutral: ui.toneNeutral, deal: ui.toneDeal,
};

export default function Badge({ tone, children, dot = true }: { tone: Tone; children: ReactNode; dot?: boolean }) {
  return <span className={`${ui.badge} ${toneClass[tone]}`}>{dot && <span className={ui.badgeDot} aria-hidden="true" />}{children}</span>;
}

// One mapping for every screen, so a status always looks the same.
const stageTone: Record<OrderStage, Tone> = { preorders: "deal", pending: "warning", processing: "info", completed: "success", cancelled: "danger" };

// compact: just the status (e.g. "Out for Delivery"), for tables where the stage is already the filter tab and the colour.
// label: the status in the reader's words (Seller Center says "Ready for pickup" for Packed); the colour follows status.
export function OrderStatusBadge({ status, compact = false, label = status }: { status: string; compact?: boolean; label?: string }) {
  const stage = orderStage(status);
  return <Badge tone={stageTone[stage]}>{compact || status === STAGE_LABEL[stage] ? label : `${STAGE_LABEL[stage]} · ${label}`}</Badge>;
}

export function PaymentBadge({ paid }: { paid: boolean }) {
  return <Badge tone={paid ? "success" : "neutral"}>{paid ? "Paid" : "Unpaid"}</Badge>;
}

export function StockBadge({ stock, threshold, availability }: { stock: number; threshold: number; availability?: Availability | undefined }) {
  if (!soldFromStock({ availability })) return availability === "pre-order" ? <Badge tone="deal">Pre-order</Badge> : <Badge tone="neutral">Unavailable</Badge>;
  const state = stockState(stock, threshold);
  return <Badge tone={state === "in" ? "success" : state === "low" ? "warning" : "danger"}>{stockLabel[state]}</Badge>;
}

const preorderTone: Record<PreorderOption["state"], [Tone, string]> = {
  open: ["success", "Open"], upcoming: ["info", "Opens later"], closed: ["neutral", "Closed"], full: ["warning", "Full"], paused: ["neutral", "Stopped by you"],
};
/** Where an option's pre-order stands; goods that are late come before anything else. stoppedText: whose words to use when it is paused. */
export function PreorderBadge({ state, overdue, stoppedText }: Pick<PreorderOption, "state" | "overdue"> & { stoppedText?: string }) {
  if (overdue) return <Badge tone="danger">Late</Badge>;
  const [tone, label] = preorderTone[state];
  return <Badge tone={tone}>{state === "paused" && stoppedText ? stoppedText : label}</Badge>;
}

/** The stock status of a whole product: with several selling options, how many of them are out of stock or low. */
export function OptionsStockBadge({ product, threshold }: { product: Sold; threshold: number }) {
  const onSale = activeOptions(product);
  const options = onSale.filter(soldFromStock);
  // Nothing is sold from stock: on pre-order, or not available.
  if (!options.length) return <StockBadge stock={0} threshold={threshold} availability={onSale.some((option) => option.availability === "pre-order") ? "pre-order" : "unavailable"} />;
  const out = options.filter((option) => option.stock <= 0).length;
  const low = options.filter((option) => stockState(option.stock, threshold) === "low").length;
  if (options.length === 1 || out === options.length || !(out || low)) return <StockBadge stock={product.stock} threshold={options.length === 1 ? threshold : 0} />;
  return <Badge tone="warning">{out ? `${out} of ${options.length} out of stock` : `${low} of ${options.length} low`}</Badge>;
}

export function ActiveBadge({ active }: { active: boolean }) {
  return <Badge tone={active ? "success" : "neutral"}>{active ? "Active" : "Inactive"}</Badge>;
}

const deliveryTone: Record<DeliveryStatus, Tone> = {
  Assigned: "warning", Accepted: "info", "Picked Up": "info", "On The Way": "info", Delivered: "success",
  "Failed Delivery": "danger", Declined: "danger", Reassigned: "neutral", Cancelled: "neutral",
};
export function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  return <Badge tone={deliveryTone[status]}>{status}</Badge>;
}

const applicationTone: Record<ApplicationStatus, Tone> = { Pending: "warning", Approved: "success", Rejected: "neutral", Suspended: "danger" };
// An approved applicant who hasn't set their password yet can't sign in, so they aren't "Active" yet.
export function ApplicationStatusBadge({ status, activated = true }: { status: ApplicationStatus; activated?: boolean }) {
  if (status === "Approved" && !activated) return <Badge tone="info">Awaiting activation</Badge>;
  return <Badge tone={applicationTone[status]}>{status === "Approved" ? "Active" : status}</Badge>;
}
