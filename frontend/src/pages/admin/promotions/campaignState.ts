/** What the list and the form of campaigns share: the colour of each state, and copying a campaign's link. Module: pages/admin/promotions. */
import type { Tone } from "../../../components/admin/Badge";
import toast from "../../../components/toast/toast";
import type { CampaignState } from "../../../frontApisRoute/promotions";
import { promotionPath } from "../../../utils/links";

export const STATE_TONES: Record<CampaignState, Tone> = { running: "success", scheduled: "warning", draft: "neutral", ended: "neutral" };

export async function copyLink(slug: string) {
  try {
    await navigator.clipboard.writeText(window.location.origin + promotionPath(slug));
    toast.success("Link copied");
  } catch {
    toast.error("We couldn't copy the link");
  }
}
