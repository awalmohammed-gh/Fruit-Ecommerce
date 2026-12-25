/**
 * The storefront sections of Settings, and where older addresses lead now. Module: pages/admin/lib; tested in
 * tests/settings-pages.test.ts.
 */
import type { Campaign } from "../../../frontApisRoute/brands";

/** Opened by section=…; only for people who manage the shop's look (marketplace:manage). */
export type StorefrontSection = "hero" | "homepage" | "banners" | "ads" | "store" | "seo";

/** Where an older address of a settings page leads now; null when it is up to date. */
export function settingsMovedTo(pathname: string, section: string | null): string | null {
  // For a short time these sections had a page of their own, which opened with the hero.
  if (pathname.startsWith("/admin/storefront")) return `/admin/settings?section=${encodeURIComponent(section ?? "hero")}`;
  // The broadcast form: the Send to customers tab of the Notification Center (the inbox for those who may not send).
  if (section === "notifications") return "/admin/notifications?tab=send";
  if (section === "general") return "/admin/settings?section=preferences";
  if (section === "account") return "/admin/settings?section=profile";
  return null;
}

/** The brand adverts running in the hero, then the ones already paid and waiting for their day. */
export const heroAdverts = <Advert extends Pick<Campaign, "places" | "state" | "startsAt">>(campaigns: Advert[]) =>
  campaigns.filter(({ places, state }) => places.includes("home-banner") && (state === "running" || state === "scheduled"))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
