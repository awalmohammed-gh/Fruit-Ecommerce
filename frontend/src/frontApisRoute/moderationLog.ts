/**
 * API client for the platform moderation log (Phase 10 step 6). Module: marketplace moderation.
 * Uses the cookie-aware apiRequest (./client.ts): GET /api/admin/marketplace/moderation-log, which the server allows
 * only with activity:read (or to the super admin). Read-only; there is nothing to change here.
 * Query: kind (seller, listing, report or promotion; empty for all), seller (a seller's public address) and before
 * (the previous page's nextBefore).
 */
import { apiRequest } from "./client";
import { toQuery } from "./products";

export type ModerationKind = "seller" | "listing" | "report" | "promotion";

/** One decision. Which optional fields are set depends on the action. */
export interface ModerationEntry {
  key: string;
  at: string;
  kind: ModerationKind;
  action: string;
  /** The admin's email. */
  actor: string;
  seller?: { name: string; slug: string } | null;
  product?: { _id: string; name: string; slug: string } | null;
  campaign?: { _id: string; name: string; slug: string };
  status?: string | null;
  operationalStatus?: string | null;
  moderationStatus?: string | null;
  trusted?: boolean | null;
  /** The stated reason; for promotions, the campaign and its dates or what an edit changed. */
  reason?: string | null;
  /** Report dismissals: how many reports were closed. */
  count?: number;
}

export interface ModerationPage {
  entries: ModerationEntry[];
  seller: { name: string; slug: string } | null;
  nextBefore: string | null;
}

export const moderationLogApi = {
  page: (query: { kind?: ModerationKind | ""; seller?: string; before?: string }) =>
    apiRequest<ModerationPage>(`/admin/marketplace/moderation-log${toQuery(query)}`),
};
