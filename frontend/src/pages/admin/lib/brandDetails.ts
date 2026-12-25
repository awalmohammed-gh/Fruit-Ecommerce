/** An empty company, and which of its needed details are still missing. Used by the brand and campaign forms. */
import type { BrandInput } from "../../../frontApisRoute/brands";

export const NEW_BRAND: BrandInput = { name: "", contactName: "", email: "", phone: "", website: "", business: "", notes: "" };
const NEEDED: [keyof BrandInput, string][] = [["name", "the brand name"], ["contactName", "the contact person"], ["phone", "the phone number"], ["email", "the email"]];
export const missingDetails = (brand: BrandInput) => NEEDED.filter(([key]) => !brand[key].trim()).map(([, words]) => words);
