/**
 * What the "Delete?" question says for each advert. Module: pages/admin (Brand Advertising and Boosts pages).
 * The server decides what deleting does (`deletion`, backend services/advertDeletion.ts) and sends it with each advert:
 * "erased" (never paid), "hidden" (its payment record stays) or null (can't be deleted yet).
 */
export type Deletion = "erased" | "hidden" | null;

/**
 * @param who who pays for it: "brand" or "seller".
 * @param hasLink a brand has its private payment link, which then stops working.
 */
export function deletionWords(deletion: Deletion, paid: boolean, who: "brand" | "seller", hasLink = false) {
  const link = hasLink ? " Its payment link stops working." : "";
  if (deletion === "erased") return `It was never paid, so it is erased for good${who === "brand" ? ", with the pictures nothing else uses" : ", also from the seller's list"}. You can't bring it back.${link}`;
  if (paid) return "It leaves this list. Its payment stays in Revenue, and you can bring it back from Deleted. Deleting sends no money back.";
  return `It leaves this list. A hidden record stays in case a payment the ${who} started still arrives: then it comes back by itself.${link}`;
}
