/**
 * What a business tried on the page for brands (BrandLanding.tsx), carried to the request form (PromoteBrand.tsx): its
 * name and its picture. The form adds the phone picture and its answers, so going back to the plans to change the plan
 * loses nothing. Module: promoteBrand. Kept only in this tab's memory, never stored or sent: a reload forgets it, and a
 * picture leaves the device only when the business sends the form.
 */
import type { Answers } from "./form";

export interface BrandDraft { name: string; picture: File | null; phone?: File | null; answers?: Answers }
let draft: BrandDraft = { name: "", picture: null };
export const saveDraft = (next: BrandDraft) => { draft = next; };
export const readDraft = () => draft;
/** After sending: the next request starts empty. */
export const clearDraft = () => { draft = { name: "", picture: null }; };
