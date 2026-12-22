/**
 * Following stores (backend routes/followRoutes.ts, /api/follows). Module: following stores. Every call is for the
 * signed-in customer only; a store is named by its public slug.
 */
import { apiRequest } from "./client";

/** Whether the customer follows a store, and its follower count. */
export interface FollowState { following: boolean; followers: number }
/** A store in the customer's "Stores you follow" list. */
export interface FollowedStore {
  slug: string; name: string; logo: string; location: string; verified: boolean; official: boolean;
  followers: number; followedAt: string;
}

const path = (slug: string) => `/follows/${encodeURIComponent(slug)}`;

export const followsApi = {
  list: () => apiRequest<{ stores: FollowedStore[] }>("/follows"),
  state: (slug: string) => apiRequest<FollowState>(path(slug)),
  follow: (slug: string) => apiRequest<FollowState>(path(slug), { method: "PUT" }),
  unfollow: (slug: string) => apiRequest<FollowState>(path(slug), { method: "DELETE" }),
};
