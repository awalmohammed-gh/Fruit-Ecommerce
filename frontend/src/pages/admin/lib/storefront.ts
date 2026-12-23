/**
 * The sections of Marketing → Storefront, and where the old settings addresses lead now. Module: pages/admin/lib;
 * tested in tests/storefront.test.ts.
 */
import type { Campaign } from "../../../frontApisRoute/brands";

export const STOREFRONT_SECTIONS = ["hero", "homepage", "banners", "ads", "store", "seo"] as const;
export type StorefrontSection = typeof STOREFRONT_SECTIONS[number];

/** Where a section that left Settings is now; null for the ones still there. */
export function settingsMovedTo(section: string | null): string | null {
  if (section === "notifications") return "/admin/notifications";
  if (section === "general") return "/admin/settings?section=preferences";
  return STOREFRONT_SECTIONS.some((id) => id === section) ? `/admin/storefront?section=${section}` : null;
}

/** The brand adverts running in the hero, then the ones already paid and waiting for their day. */
export const heroAdverts = <Advert extends Pick<Campaign, "places" | "state" | "startsAt">>(campaigns: Advert[]) =>
  campaigns.filter(({ places, state }) => places.includes("home-banner") && (state === "running" || state === "scheduled"))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
