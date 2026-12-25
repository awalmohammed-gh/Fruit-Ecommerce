/**
 * API client for the Phase 14 platform administration pages. Module: platform administration.
 * Uses the cookie-aware apiRequest (./client.ts). The server checks every permission again; these calls only fetch
 * and send data:
 * - overview: GET /api/admin/overview, the dashboard figures (blocks the operator's permissions don't cover are absent);
 * - badges: GET /api/admin/overview/badges, the sidebar's waiting-work counts (only the operator's own duties);
 * - attention: GET /api/admin/overview/attention, "Needs Your Attention" on the dashboard (only the operator's own duties);
 * - changes: GET /api/admin/overview/changes, when the areas the operator may see last changed (hooks/useLiveChanges.ts);
 * - vendorPerformance: GET /api/admin/vendors/:id/performance (vendors:read; recorded in the seller's activity);
 * - vendorActivity: GET /api/admin/vendors/:id/activity (activity:read);
 * - auditLog: GET /api/admin/audit-log (activity:read; administrator changes only for the super admin);
 * - broadcasts: GET /api/admin/notifications/broadcasts (notifications:broadcast);
 * - administratorsApi: the super admin's administrator accounts (GET/POST /api/admin/administrators, PATCH
 *   /api/admin/administrators/:id, POST /api/admin/administrators/:id/revoke-sessions, GET .../activity).
 */
import { apiRequest } from "./client";
import type { ChangeMarks } from "../utils/liveChanges";
import { toQuery } from "./products";
import type { AdminBadgeCounts } from "../utils/navBadges";
import type { ActionList, TaskStatus } from "../utils/actionCenter";

export interface SalesPeriod { grossSales: number; orders: number; greenFarmSales: number; sellerSales: number; commission: number; platformRevenue: number }
/** One figure over the dashboard's period: its total, the total of the same length of time before, and its trend line. */
export interface Trend { current: number; previous: number; line: number[] }
/** How a total grew over the period: how many joined, and the total along the way. */
export interface Growth { days: number; joined: number; line: number[] }
export interface PlatformOverview {
  generatedAt: string;
  sellers?: { registered: number; active: number; paused: number; suspended: number; pendingApplications: number; changesRequested: number; trend: Growth };
  catalogue?: { live: number; greenFarm: number; sellers: number; awaitingReview: number; reported: number };
  customers?: { total: number; active: number; newThisMonth: number; trend: Growth };
  sales?: { totalOrders: number; commissionRate: number; allTime: SalesPeriod; thisMonth: SalesPeriod;
    trend: { days: number; grossSales: Trend; platformRevenue: Trend; orders: Trend } };
  /** Orders by stage (orders:read or orders:write). */
  orders?: { stages: Record<"preorders" | "pending" | "processing" | "completed" | "cancelled", number> };
  delivery?: { windowDays: number; finished: number; delivered: number; cancelled: number; deliveredRate: number | null; cancellationRate: number | null;
    averageDeliveryHours: number | null; failedAttempts: number; underWay: number; /** Confirmed orders nobody carries yet. */ waiting: number;
    /** Of those, the ones a rider already tried and failed to deliver. */ failedWaiting: number };
  recent?: AuditEntry[];
}

export interface VendorPerformance {
  orders: { total: number; last30Days: number; open: number; byStatus: Record<string, number> };
  sales: { grossSales: number; last30Days: number; averageOrderValue: number };
  fulfilment: { finished: number; deliveredRate: number | null; cancellationRate: number | null; cancelledBySeller: number; averageConfirmHours: number | null };
  catalogue: { liveListings: number; reviewCount: number; rating: number; reportedListings: number };
  customers: number;
}

export interface VendorActivityEvent {
  _id: string; action: string; actor: string; createdAt: string; status?: string; operationalStatus?: string; moderationStatus?: string;
  reason?: string; trusted?: boolean; documentKind?: string; targetProductId?: string; targetOrderId?: string;
}

export type AuditKind = "sellers" | "listings" | "access" | "applications" | "administrators" | "operations";
/** One audit entry. Which optional fields are set depends on the action. */
export interface AuditEntry {
  key: string; at: string; kind: AuditKind; action: string;
  /** The administrator's email. */
  actor: string;
  seller?: { _id: string; name: string; slug: string } | null;
  product?: { _id: string; name: string } | null;
  order?: { _id: string; number: string } | null;
  application?: { _id: string; reference: string; businessName: string };
  administrator?: { _id: string; email: string; fullName: string } | null;
  /** What an operation was about (kind "operations", Phase 17). A customer has no label: only its account ID is kept. */
  subject?: { kind: string; id: string; label: string };
  status?: string; operationalStatus?: string; moderationStatus?: string; trusted?: boolean; documentKind?: string; reason?: string;
}

export interface Broadcast { _id: string; audience: "customers" | "all"; title: string; message: string; type: string; link: string; createdAt: string; sentBy: string }

export interface Administrator {
  _id: string; email: string; fullName: string; isActive: boolean; permissions: string[]; mustChangePassword: boolean; lastLoginAt: string | null;
}
export interface AdministratorEvent { _id: string; actorEmail: string; operatorId: string; action: "created" | "changed" | "credentials-reset" | "sessions-revoked"; createdAt: string }

const json = (method: "POST" | "PATCH", input: unknown) => ({ method, body: JSON.stringify(input) });

export const platformAdminApi = {
  /** @param days the dashboard's period: 7, 30, 90 or 365. */
  overview: (days: number) => apiRequest<{ overview: PlatformOverview }>(`/admin/overview?days=${days}`),
  badges: () => apiRequest<{ badges: AdminBadgeCounts }>("/admin/overview/badges"),
  attention: (status: TaskStatus, limit: number) => apiRequest<ActionList>(`/admin/overview/attention?status=${status}&limit=${limit}`),
  changes: () => apiRequest<{ changes: ChangeMarks }>("/admin/overview/changes"),
  vendorPerformance: (id: string) => apiRequest<{ performance: VendorPerformance }>(`/admin/vendors/${encodeURIComponent(id)}/performance`),
  vendorActivity: (id: string) => apiRequest<{ activity: VendorActivityEvent[] }>(`/admin/vendors/${encodeURIComponent(id)}/activity`),
  auditLog: (query: { kind?: AuditKind | ""; before?: string }) =>
    apiRequest<{ entries: AuditEntry[]; nextBefore: string | null }>(`/admin/audit-log${toQuery(query)}`),
  broadcasts: () => apiRequest<{ broadcasts: Broadcast[] }>("/admin/notifications/broadcasts"),
};

export const administratorsApi = {
  list: (before?: string) => apiRequest<{ administrators: Administrator[]; nextCursor: string | null }>(`/admin/administrators${toQuery({ before })}`),
  activity: () => apiRequest<{ activity: AdministratorEvent[] }>("/admin/administrators/activity"),
  create: (input: { fullName: string; email: string; temporaryPassword: string; permissions: string[] }) =>
    apiRequest<{ administrator: Administrator }>("/admin/administrators", json("POST", input)),
  update: (id: string, input: { active?: boolean; permissions?: string[]; temporaryPassword?: string }) =>
    apiRequest<{ administrator: Administrator }>(`/admin/administrators/${encodeURIComponent(id)}`, json("PATCH", input)),
  revokeSessions: (id: string) => apiRequest<{ message: string }>(`/admin/administrators/${encodeURIComponent(id)}/revoke-sessions`, json("POST", {})),
};

/** Every platform permission, with what it allows, for the administrators page. Matches config/platformPermissions.ts. */
export const PLATFORM_PERMISSIONS: { key: string; label: string; description: string }[] = [
  { key: "vendors:read", label: "View sellers", description: "Seller applications, seller profiles and performance." },
  { key: "vendors:manage", label: "Manage sellers", description: "Approve, reject, suspend and reinstate sellers; open private documents." },
  { key: "catalog:read", label: "View products", description: "GreenFarm's products, sellers' listings and stock." },
  { key: "catalog:write", label: "Manage products", description: "Edit products and stock, review sellers' listings and reports." },
  { key: "categories:manage", label: "Manage categories", description: "Add, edit and arrange categories." },
  { key: "customers:read", label: "View customers", description: "Customer accounts and their orders." },
  { key: "customers:write", label: "Manage customers", description: "Suspend and reactivate customer accounts." },
  { key: "orders:read", label: "View orders", description: "Every order and its details." },
  { key: "orders:write", label: "Manage orders", description: "Change order status and cancel orders. Riders are Manage delivery." },
  { key: "delivery:read", label: "View delivery", description: "Riders, applications, orders that need a rider, deliveries and fees." },
  { key: "delivery:write", label: "Manage delivery", description: "Approve riders, give them orders and set the price of a route." },
  { key: "finance:read", label: "View finance", description: "What GreenFarm earns, percentages, sellers' money, riders' cash and refunds." },
  { key: "finance:write", label: "Pay sellers and refund", description: "Record payments to sellers, refunds and corrections, count riders' cash and check mobile money." },
  { key: "reports:read", label: "View reports", description: "The shop's total sales and revenue, and their reports." },
  { key: "marketplace:manage", label: "Manage marketplace", description: "Store settings, homepage, featured sellers, boosts and promotions." },
  { key: "notifications:broadcast", label: "Send notifications", description: "Send notices to all customers or everyone." },
  { key: "activity:read", label: "View audit logs", description: "Shows what every staff member and seller does. Best kept to yourself." },
];
