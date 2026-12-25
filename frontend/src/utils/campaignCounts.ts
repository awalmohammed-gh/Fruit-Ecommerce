/**
 * Counting how often a promotion campaign is seen and opened. Module: storefront promotions; pure
 * (tests/promotion-page.test.ts). hooks/useCampaignCount.ts does the watching and sending; the server decides what counts
 * (backend/services/promotionCounts.ts).
 */
export type CampaignEvent = "seen" | "opened" | "product";

/**
 * Reports each thing once for every time a page is opened. Opening a banner counts as seeing it too, so openings can't
 * pass views.
 * @param send makes the request.
 * @returns a function that takes what happened, and for a product which one it was.
 */
export function campaignCounter(send: (events: CampaignEvent[]) => void) {
  const told = new Set<string>();
  return (event: CampaignEvent, which = "") => {
    const events = (event === "opened" ? ["seen", "opened"] as const : [event]).filter((name) => !told.has(name + which));
    if (!events.length) return;
    for (const name of events) told.add(name + which);
    send([...events]);
  };
}
