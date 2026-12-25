/**
 * Delivery API services (feature: delivery partner portal and delivery management). Module: frontApisRoute.
 * deliveryApi: the partner's own side (apply, check status, activate, sign in, profile, their deliveries and each step
 * of a delivery). Partners have their own accounts and session, separate from customers; applying, checking status and
 * activating are public and use the email plus the reference code. deliveryAdminApi: applications, partners and
 * assignments for admins with the delivery permission. A 403 from the partner endpoints (suspended mid-shift) raises
 * PARTNER_BLOCKED_EVENT.
 */
import { ApiError, apiRequest } from "./client";
import { toQuery, type Pagination } from "./products";
import type { DoorPayment, MobileMoney, PaymentWay } from "../utils/doorPayment";
import type { RiderBadgeCounts } from "../utils/navBadges";
import type { ChangeMarks } from "../utils/liveChanges";
import type { DeliveryHistoryEntry, DeliveryStatus, Order, OrderAddress, OrderStatus, PickupPoint, TransportType, TripSummary } from "../types";

export type IdType = "ghana-card" | "passport" | "voter-id" | "drivers-license";
export type Availability = "full-time" | "weekdays" | "weekends" | "evenings" | "flexible";
export type ApplicationStatus = "Pending" | "Approved" | "Rejected" | "Suspended";

/** A delivery partner account/application, as its owner sees it. Separate from customer accounts. */
export interface PartnerApplication {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  region: string;
  city: string;
  address: string;
  digitalAddress: string;
  transportType: TransportType;
  vehicleType: string;
  vehicleRegistration: string;
  licenseNumber: string;
  idType: IdType;
  idNumber: string;
  emergencyContact: { name: string; phone: string };
  availability: Availability;
  notes: string;
  applicationStatus: ApplicationStatus;
  // Set once an approved applicant chooses a password; only then can they sign in.
  accountActivated: boolean;
  isActive: boolean;
  rejectionReason: string;
  suspensionReason: string;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationInput {
  fullName: string; email: string; phone: string; dateOfBirth: string; region: string; city: string; address: string; digitalAddress: string;
  transportType: TransportType | ""; vehicleType: string; vehicleRegistration: string; licenseNumber: string;
  idType: IdType | ""; idNumber: string; emergencyContactName: string; emergencyContactPhone: string; availability: Availability | ""; notes: string;
}
export type PartnerProfileInput = Pick<ApplicationInput, "phone" | "region" | "city" | "address" | "digitalAddress" | "emergencyContactName" | "emergencyContactPhone"> & { availability: Availability };

/** A delivery as the partner carrying it sees it: only what's needed to complete it. */
export interface PartnerDelivery {
  _id: string;
  status: DeliveryStatus;
  assignedAt: string;
  completedAt: string | null;
  notes: string;
  failureReason: string;
  history: DeliveryHistoryEntry[];
  updatedAt: string;
  order: {
    _id: string;
    number: string;
    /** What the customer pays for this order: the items, `deliveryFee` and `tax`. */
    total: number;
    deliveryFee: number;
    tax: number;
    paymentMethod: "cash";
    isPaid: boolean;
    /** How the customer paid, once paid. Null before that, and on older deliveries. provider "paystack": mobile money confirmed by Paystack. */
    payment?: { method: PaymentWay; reference: string; provider?: "paystack" } | null;
    /** The rider's own part of the delivery fee. Null until they delivered it. */
    earned?: number | null;
    /** The partner can send a mobile money request to the customer's phone (Paystack) at the door. */
    momoOnline?: boolean;
    /** When the partner arrived (current delivery only), and whether a mobile money request is waiting for the customer. */
    arrivedAt?: string | null;
    momoPending?: boolean;
    /** The waiting request: masked number, network, whether the customer's one-time code is needed, Paystack's words. */
    momoRequest?: { phone: string; network: string; needsCode: boolean; display: string } | null;
    /** Requests left for this order (3 in all). */
    momoTriesLeft?: number | null;
    /** The customer's code was checked at the door (current delivery only): payment comes next. */
    codeChecked?: boolean;
    /** GreenFarm's mobile money account, for the current delivery. Null: take cash only. */
    mobileMoney?: MobileMoney | null;
    items: { name: string; image?: string; unit: string; quantity: number; /** For one. */ price: number }[];
    deliveryInstructions?: string;
    recipient: { name: string; phone: string };
    address: { line1: string; line2: string; city: string; region: string; digitalAddress: string; landmark: string };
    /** Phase 11: where to collect an independent seller's order, while it is the partner's current delivery. Null for GreenFarm's own. */
    pickup?: PickupPoint | null;
    /**
     * One checkout for several sellers (since 2026-12-22), while it is the partner's current delivery: the parts of the
     * customer's order the partner collects from each seller and delivers together, with one code and one payment
     * (`due`, for all of them). Null: the order travels alone.
     */
    trip?: TripSummary | null;
  } | null;
}
/** What the rider is told after a mobile money request or code: "code" means the customer's network sent a one-time code. */
export interface DoorAnswer { state: "paid" | "pending" | "code" | "failed" | "problem"; message: string }
/** One customer's door, finished today: every order number, how it ended and what they paid. */
export interface FinishedStop { _id: string; numbers: string[]; status: "Delivered" | "Failed Delivery"; completedAt: string; amount: number; method: PaymentWay | null }
export interface DeliverySummary {
  earnings?: { total: number; orders: { number: string; amount: number }[] };
  assigned: number;
  inProgress: number;
  completed: number;
  today: number;
  activity?: { total: number; completed: number; inProgress: number };
  /** What the rider finished today, as stops (parts brought to one customer together are one), newest first. Missing from an older server. */
  day?: { delivered: number; failed: number; finished: FinishedStop[] };
  /** Today's payments; held is every cash order still to hand in, and limit what the office wants a rider to stay under. */
  cash?: { collected: number; mobileMoney: number; expected: number; held: number; heldOrders: number; limit: number; /** Missing from past hand-ins and not settled yet. */ missing?: number };
}
/** Finished deliveries: "Closed" is every one that never went to the customer; from and to are the days they ended. */
export interface HistoryQuery { status?: DeliveryStatus | "Closed" | ""; from?: string; to?: string; page?: number; q?: string }
/** What a period's finished deliveries add up to; `days` are the days with a delivered order, newest first. */
export interface HistoryTotals {
  delivered: number; failed: number; closed: number;
  earned: number; cash: number; mobileMoney: number;
  days: { date: string; delivered: number; earned: number }[];
}

export const FAILURE_REASONS = ["Customer unreachable", "Wrong or incomplete address", "Customer refused delivery", "Customer asked to reschedule", "Vehicle problem", "Other"] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

// A 403 from the partner endpoints means the account was suspended mid-shift (401s are handled in client.ts).
export const PARTNER_BLOCKED_EVENT = "greenfarm:partner-blocked";
async function partnerRequest<T>(path: string, options?: RequestInit) {
  try {
    return await apiRequest<T>(path, options);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) window.dispatchEvent(new Event(PARTNER_BLOCKED_EVENT));
    throw error;
  }
}
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const delivery = (id: string, action: string) => `/delivery/deliveries/${encodeURIComponent(id)}/${action}`;
type DeliveryResult = { delivery: PartnerDelivery; message: string };

// Delivery partners have their own accounts and session, separate from customers.
// Applying, checking status and activating are public; the email + reference code prove who applied.
export const deliveryApi = {
  apply: (input: ApplicationInput) => apiRequest<{ application: PartnerApplication; reference: string; message: string }>("/delivery/application", json("POST", input)),
  status: (email: string, reference: string) => apiRequest<{ application: PartnerApplication }>("/delivery/application/status", json("POST", { email, reference })),
  activate: (email: string, reference: string, password: string) =>
    apiRequest<{ partner: PartnerApplication; message: string }>("/delivery/activate", json("POST", { email, reference, password })),
  login: (email: string, password: string) => apiRequest<{ partner: PartnerApplication; message: string }>("/delivery/login", json("POST", { email, password })),
  logout: () => apiRequest<{ message: string }>("/delivery/logout", json("POST")),
  logoutEverywhere: () => apiRequest<{ message: string }>("/delivery/logout-everywhere", json("POST")),
  // The signed-in partner after a refresh, or null when nobody is signed in.
  me: () => apiRequest<{ partner: PartnerApplication | null }>("/delivery/me"),
  profile: () => partnerRequest<{ partner: PartnerApplication }>("/delivery/profile"),
  /** Only the details sent are changed; the emergency contact's name and phone go together. */
  updateProfile: (input: Partial<PartnerProfileInput>) => partnerRequest<{ partner: PartnerApplication; message: string }>("/delivery/profile", json("PATCH", input)),
  // Signs out the partner's other devices; this browser gets a fresh sign-in.
  changePassword: (currentPassword: string, newPassword: string) => partnerRequest<{ message: string }>("/delivery/password", json("PATCH", { currentPassword, newPassword })),
  // A forgotten password, as for customers (auth.ts): ask for a link, check it, then set a new password with it.
  forgotPassword: (email: string) => apiRequest<{ message: string }>("/delivery/forgot-password", json("POST", { email })),
  validateResetToken: (token: string) => apiRequest<{ valid: true; expiresAt: string }>("/delivery/reset-password/validate", json("POST", { token })),
  resetPassword: (token: string, password: string) => apiRequest<{ message: string }>("/delivery/reset-password", json("POST", { token, password })),
  summary: () => partnerRequest<{ summary: DeliverySummary }>("/delivery/summary"),
  /** The sidebar badge: the rider's own deliveries waiting to be accepted. */
  badges: () => partnerRequest<{ badges: RiderBadgeCounts }>("/delivery/badges"),
  /** When the rider's own deliveries last changed: one time, no data (hooks/useLiveChanges.ts). */
  changes: () => partnerRequest<{ changes: ChangeMarks }>("/delivery/changes"),
  active: () => partnerRequest<{ deliveries: PartnerDelivery[] }>("/delivery/deliveries"),
  get: (id: string) => partnerRequest<{ delivery: PartnerDelivery }>(`/delivery/deliveries/${encodeURIComponent(id)}`),
  history: (query: HistoryQuery) => partnerRequest<{ deliveries: PartnerDelivery[]; pagination: Pagination }>(`/delivery/deliveries${toQuery({ view: "history", ...query })}`),
  historyTotals: (days: { from?: string; to?: string }) => partnerRequest<{ totals: HistoryTotals }>(`/delivery/history-totals${toQuery(days)}`),
  advance: (id: string, status: "Accepted" | "Picked Up" | "On The Way") => partnerRequest<DeliveryResult>(delivery(id, "status"), json("PATCH", { status })),
  decline: (id: string, reason: string) => partnerRequest<DeliveryResult>(delivery(id, "decline"), json("POST", { reason })),
  fail: (id: string, reason: FailureReason, note: string) => partnerRequest<DeliveryResult>(delivery(id, "fail"), json("POST", { reason, note })),
  // At the door: the customer checked the items and gave the code, checked at once. Payment comes after it.
  checkCode: (id: string, otp: string) => partnerRequest<DeliveryResult>(delivery(id, "code"), json("POST", { otp, itemsChecked: true })),
  // Finishes it with how the customer paid; the code only when it wasn't checked first (older pages). No payment: paid on their order page.
  deliver: (id: string, otp: string, payment: DoorPayment | null) =>
    partnerRequest<DeliveryResult>(delivery(id, "deliver"), json("POST", { otp, itemsChecked: true, ...(payment && { payment }) })),
  // Mobile money at the door: send the request to the customer's number (the server charges the order's total), type the
  // one-time code some networks send, ask whether it was approved, or cancel it to take cash.
  momoCharge: (id: string, phone: string, network: string) => partnerRequest<DoorAnswer>(delivery(id, "momo"), json("POST", { phone, network })),
  momoCode: (id: string, code: string) => partnerRequest<DoorAnswer>(delivery(id, "momo/code"), json("POST", { code })),
  momoCheck: (id: string) => partnerRequest<{ state: string; message: string }>(delivery(id, "momo/check"), json("POST")),
  momoCancel: (id: string) => partnerRequest<{ state: string; message: string }>(delivery(id, "momo/cancel"), json("POST")),
  location: (id: string, lat: number, lng: number) => partnerRequest<{ message: string }>(delivery(id, "location"), json("PATCH", { lat, lng })),
};

// ---------- Management ----------

export interface ApplicationRow {
  _id: string; fullName: string; email: string; phone: string; region: string; city: string;
  transportType: TransportType; vehicleType: string; applicationStatus: ApplicationStatus; accountActivated: boolean; isActive: boolean;
  createdAt: string; approvedAt: string | null;
}
export interface ApplicationDetail extends PartnerApplication {
  approvedBy: string;
  statusHistory: { status: ApplicationStatus; note: string; by: string; at: string }[];
  activeDeliveries: number;
  completedDeliveries: number;
  failedDeliveries: number;
  lastDeliveredAt: string | null;
  /** They applied before and were turned down: when, and the reason they were given. */
  before?: { appliedAt: string; reason: string };
}
/** cashHeld: delivered cash orders the rider hasn't handed in yet. Null for staff who don't look after the money. */
export type PartnerRow = ApplicationRow & {
  activeDeliveries: number; completedDeliveries: number; failedDeliveries: number; lastDeliveredAt: string | null; cashHeld: number | null; atCashLimit: boolean;
};
/** Tabs of deliveries. open: every delivery a rider still has; failed: every failed attempt ever. */
export type TrackingGroup = "open" | "assigned" | "picked-up" | "on-the-way" | "delivered" | "failed" | "closed";
/** waiting: orders without a rider; issues: those of them a rider could not deliver or turned down. */
export type DeliveryCounts = Record<TrackingGroup | "waiting" | "issues" | "all", number>;
/** What both lists can be narrowed to. Everything is about the order, except that `q` also finds the rider of a delivery. */
export interface DeliveryFilters { q?: string; vendor?: string; area?: string; payment?: "collect" | "paid" | ""; days?: string }
/** An order without a rider. lastAttempt: who tried last and why it didn't work, when it came back. */
export type WaitingOrder = Order & { lastAttempt: { _id: string; reason: string; at: string | null; riderId: string | null; rider: string } | null };
export interface AreaNeed { region: string; waiting: number; riders: number }
export interface DeliveryOverview { counts: DeliveryCounts; sellers: { _id: string; name: string }[]; areas: AreaNeed[] }
/** One step of a delivery, or ("Ready") an order packed for its first rider. note: why it failed. */
export interface DeliveryEvent { at: string; kind: DeliveryStatus | "Ready"; number: string; orderId: string; deliveryId: string | null; rider: string; note: string }
/** A rider with an order now. seen: where their phone was last, only while they are out with it. */
export interface RiderOut {
  _id: string; fullName: string; phone: string; transportType: TransportType; seen: { lat: number; lng: number; updatedAt: string } | null;
  stops: { _id: string; number: string; status: DeliveryStatus; city: string; region: string }[];
}

/** A delivery assignment with its partner and order, for management tracking. */
export interface Assignment {
  _id: string;
  status: DeliveryStatus;
  active: boolean;
  assignedAt: string;
  assignedBy: string;
  completedAt: string | null;
  notes: string;
  failureReason: string;
  history: DeliveryHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  /** Lists only: where it is collected; null for GreenFarm's own. */
  pickupFrom?: PickupPoint | null;
  deliveryPartner: { _id: string; fullName: string; phone: string; email?: string; region?: string; transportType?: TransportType; vehicleType?: string } | null;
  order: {
    _id: string; number: string; customer: { name: string }; shippingAddress: OrderAddress; status: OrderStatus; total: number; isPaid: boolean; paymentMethod: "cash"; payment?: { method: PaymentWay; reference?: string };
    items?: { name: string; unit: string; quantity: number; price: number }[]; createdAt?: string; trip?: string | null;
  } | null;
}

export const deliveryAdminApi = {
  applications: (query: { status?: ApplicationStatus | ""; q?: string; region?: string; transport?: string; page?: number; limit?: number } = {}) =>
    apiRequest<{ applications: ApplicationRow[]; counts: Record<ApplicationStatus | "all", number>; pagination: Pagination }>(`/admin/delivery/applications${toQuery(query)}`),
  application: (id: string) => apiRequest<{ application: ApplicationDetail }>(`/admin/delivery/applications/${encodeURIComponent(id)}`),
  review: (id: string, status: ApplicationStatus, reason = "") =>
    apiRequest<{ application: ApplicationRow; openDeliveries: number; /** After suspending: orders sent back to the office, by whether the rider had the goods. */ returned?: { waiting: number; carried: number }; message: string }>(`/admin/delivery/applications/${encodeURIComponent(id)}/status`, json("PATCH", { status, reason })),
  // For an approved applicant who lost their reference code; the admin passes the new code on by phone.
  activationCode: (id: string) => apiRequest<{ reference: string; message: string }>(`/admin/delivery/applications/${encodeURIComponent(id)}/activation-code`, json("POST")),
  partners: (available = false) => apiRequest<{ partners: PartnerRow[]; cashLimit: number | null }>(`/admin/delivery/partners${available ? "?available=true" : ""}`),
  // The cards, the filters' choices and the regions; the latest events; riders with an order now.
  overview: () => apiRequest<{ overview: DeliveryOverview }>("/admin/delivery/overview"),
  activity: (limit: number) => apiRequest<{ events: DeliveryEvent[] }>(`/admin/delivery/activity${toQuery({ limit })}`),
  map: () => apiRequest<{ riders: RiderOut[] }>("/admin/delivery/map"),
  // Several orders to their riders at once (at most 20 a request); each keeps its own rules, so some can be refused.
  /** cashLimitReason: why riders at the cash limit get these orders anyway (the server refuses them without one). */
  assignMany: (orders: { orderId: string; partnerId: string }[], notes = "", cashLimitReason = "") =>
    apiRequest<{ given: string[]; refused: { id: string; reason: string }[] }>("/admin/delivery/assign", json("POST", { orders, notes, cashLimitReason })),
  assignments: (query: DeliveryFilters & { status?: TrackingGroup | ""; page?: number; limit?: number } = {}) =>
    apiRequest<{ assignments: Assignment[]; counts: DeliveryCounts; pagination: Pagination }>(`/admin/delivery/assignments${toQuery(query)}`),
  // Confirmed orders nobody carries yet, the oldest first; and one order that is or was delivery's work.
  waiting: (query: DeliveryFilters & { issues?: "true" | ""; page?: number; limit?: number } = {}) =>
    apiRequest<{ orders: WaitingOrder[]; counts: DeliveryCounts; pagination: Pagination }>(`/admin/delivery/orders${toQuery({ ...query })}`),
  order: (id: string) => apiRequest<{ order: Order }>(`/admin/delivery/orders/${encodeURIComponent(id)}`),
  assignment: (id: string) => apiRequest<{ assignment: Assignment; attempts: Assignment[] }>(`/admin/delivery/assignments/${encodeURIComponent(id)}`),
};
