/**
 * The rider's Profile page (pages/delivery/DeliveryProfile.tsx): the details they may change, checked before sending.
 * Module: utils. No requests. The server checks the same rules again (backend/middleware/validate.ts partnerProfile).
 * - detailsOf: a rider's saved details in the form's shape.
 * - detailErrors: what is wrong with the given fields, in words; empty when they can be saved.
 * - changedDetails: only what differs from what is saved; the emergency contact's name and phone always go together.
 * - lastDigits: a paper's number with only its end showing, since the page may be open in public.
 */
import type { PartnerApplication, PartnerProfileInput } from "../frontApisRoute/delivery.ts";

export type Detail = keyof PartnerProfileInput;

export const detailsOf = (partner: PartnerApplication): PartnerProfileInput => ({
  phone: partner.phone, region: partner.region, city: partner.city, address: partner.address, digitalAddress: partner.digitalAddress,
  availability: partner.availability, emergencyContactName: partner.emergencyContact.name, emergencyContactPhone: partner.emergencyContact.phone,
});

const digits = (phone: string) => phone.replace(/\D/g, "");
/** 055 123 4567 is +233551234567: the last nine digits are the same. */
const samePhone = (one: string, other: string) => digits(one).slice(-9) === digits(other).slice(-9);

const EMPTY: Partial<Record<Detail, string>> = {
  phone: "Enter your phone number.", city: "Enter your city or area.", address: "Enter your address.",
  emergencyContactName: "Enter the person's name.", emergencyContactPhone: "Enter the person's phone number.",
};
export function detailErrors(details: PartnerProfileInput, fields: readonly Detail[]) {
  const errors: Partial<Record<Detail, string>> = {};
  for (const field of fields) {
    const value = details[field].trim();
    const isPhone = field === "phone" || field === "emergencyContactPhone";
    if (!value) { if (EMPTY[field]) errors[field] = EMPTY[field]; }
    else if (isPhone && (!/^[+\d\s().-]+$/.test(value) || digits(value).length < 7 || digits(value).length > 15)) errors[field] = "Enter a valid phone number.";
    else if (isPhone && samePhone(details.phone, details.emergencyContactPhone))
      errors[field] = field === "phone" ? "This is your emergency contact's number. Use your own." : "Use someone else's number, not your own.";
  }
  return errors;
}

export function changedDetails(saved: PartnerProfileInput, details: PartnerProfileInput): Partial<PartnerProfileInput> {
  const names = (Object.keys(saved) as Detail[]).filter((name) => details[name].trim() !== saved[name]);
  if (names.some((name) => name.startsWith("emergencyContact"))) names.push("emergencyContactName", "emergencyContactPhone");
  return Object.fromEntries(names.map((name) => [name, details[name].trim()]));
}

export const lastDigits = (number: string) => (number.length > 4 ? `•••• ${number.slice(-4)}` : number);
