/**
 * useCampaignCount(slug): counts a promotion campaign as seen, as opened, or one of its products as opened, once for
 * every time the page is opened. Module: hooks; used by components/promotions/CampaignBanners.tsx and pages/Promotion.tsx.
 * The rules are in utils/campaignCounts.ts. A lost request is just lost: counting never shows an error or slows the page.
 * Nothing about the shopper is sent: no cookies, no sign-in, only which campaign.
 */
import { useMemo } from "react";
import { apiBaseUrl } from "../pwa/connection";
import { campaignCounter } from "../utils/campaignCounts";

export function useCampaignCount(slug: string) {
  return useMemo(() => campaignCounter((events) => {
    void fetch(`${apiBaseUrl}/content/promotions/${encodeURIComponent(slug)}/count`, {
      // keepalive: following a link may end the page before this has gone.
      method: "POST", keepalive: true, credentials: "omit", headers: { "Content-Type": "application/json", "X-GreenFarm-Request": "true" }, body: JSON.stringify({ events }),
    }).catch(() => undefined);
  }), [slug]);
}
