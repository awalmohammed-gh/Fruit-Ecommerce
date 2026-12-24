/**
 * What a business tried on the page for brands (BrandLanding.tsx), carried to the request form (PromoteBrand.tsx): its
 * name and its picture. Module: promoteBrand. Kept only in this tab's memory, never stored or sent: a reload forgets it,
 * and the picture leaves the device only when the business sends the form.
 */
export interface BrandDraft { name: string; picture: File | null }
let draft: BrandDraft = { name: "", picture: null };
export const saveDraft = (next: BrandDraft) => { draft = next; };
export const readDraft = () => draft;
