/**
 * The seller application form's rules (Seller Center Phase B). Feature: seller onboarding.
 * Pure functions with no imports, used by pages/sellerCenter/SellerApply.tsx and its steps, and unit-tested in
 * tests/seller-application.test.ts.
 * - The steps, field names and empty form.
 * - stepErrors(step, data): the messages to show under each field before moving on. They mirror the server's
 *   checks (backend/services/sellerApplication.ts) so most mistakes are caught on the spot, but the server checks
 *   everything again on submission; this is a convenience, not a safeguard.
 * - slugFromName: the suggested shop address. ghanaRegions mirrors backend/config/regions.ts.
 * Security: none here; nothing in the browser decides who may sell.
 */

export const applicationFieldNames = [
  "businessName", "slug", "businessCategory", "description", "businessPhone", "whatsapp", "registrationNumber", "logo",
  "region", "city", "address", "digitalAddress", "pickupNotes",
] as const;
export type ApplicationField = typeof applicationFieldNames[number];
export type ApplicationData = Record<ApplicationField, string>;
export type FieldErrors = Partial<Record<ApplicationField, string>>;
export type DocumentKind = "ghana-card" | "business-certificate";

export const emptyApplication = (): ApplicationData =>
  Object.fromEntries(applicationFieldNames.map((name) => [name, ""])) as ApplicationData;

export const applicationSteps = [
  { id: 1, title: "Account", hint: "Your GreenFarm account" },
  { id: 2, title: "Business", hint: "Name, category and contact" },
  { id: 3, title: "Location", hint: "Where you operate" },
  { id: 4, title: "Verification", hint: "Optional documents" },
  { id: 5, title: "Review", hint: "Check and submit" },
] as const;
export const LAST_STEP = applicationSteps.length;

/** Which step each field is entered on, so a problem found on submission can send the applicant back to it. */
export const fieldStep: Record<ApplicationField, number> = {
  businessName: 2, slug: 2, businessCategory: 2, description: 2, businessPhone: 2, whatsapp: 2, registrationNumber: 2, logo: 2,
  region: 3, city: 3, address: 3, digitalAddress: 3, pickupNotes: 3,
};

/** Keep in step with backend/config/regions.ts (the 16 regions of Ghana). */
export const ghanaRegions = [
  "Ahafo", "Ashanti", "Bono", "Bono East", "Central", "Eastern", "Greater Accra", "North East", "Northern", "Oti",
  "Savannah", "Upper East", "Upper West", "Volta", "Western", "Western North",
];

export const limits: Record<ApplicationField, number> = {
  businessName: 120, slug: 60, businessCategory: 80, description: 1000, businessPhone: 25, whatsapp: 25,
  registrationNumber: 100, logo: 2048, region: 40, city: 70, address: 200, digitalAddress: 20, pickupNotes: 300,
};
export const MIN_DESCRIPTION = 20;
export const DOCUMENT_MAX_BYTES = 4 * 1024 * 1024;
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const digitalAddressPattern = /^[A-Z]{2}-\d{3,4}-\d{4}$/;
/** The server's phone rule (backend/middleware/validate.ts phone): digits, spaces, + ( ) . -, and 7 to 15 digits. */
export function validPhone(value: string) {
  const digits = value.replace(/\D/g, "").length;
  return /^[+\d\s().-]+$/.test(value) && digits >= 7 && digits <= 15;
}

/** A suggested shop address from the business name: "Ama's Farm Shop" becomes "amas-farm-shop". */
export function slugFromName(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f']/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 60).replace(/-+$/, "");
}

/** Whether a shop address has the right shape (taken or not is the server's answer). */
export const usableSlug = (slug: string) => slug.length <= 60 && slug !== "greenfarm" && slugPattern.test(slug);

/**
 * The problems to fix before leaving a step. Step 1 (account) and step 4 (optional documents) have no fields.
 * @returns field name to message; empty when the step is complete.
 */
export function stepErrors(step: number, data: ApplicationData): FieldErrors {
  const errors: FieldErrors = {};
  const value = (field: ApplicationField) => data[field].trim();
  const tooLong = (field: ApplicationField, label: string) => {
    if (value(field).length > limits[field]) errors[field] = `${label} must be ${limits[field]} characters or fewer`;
  };
  if (step === 2) {
    if (!value("businessName")) errors.businessName = "Enter your business name";
    else tooLong("businessName", "Business name");
    const slug = value("slug").toLowerCase();
    if (!slug) errors.slug = "Choose a shop address";
    else if (slug === "greenfarm") errors.slug = "That address belongs to GreenFarm. Choose another.";
    else if (!usableSlug(slug)) errors.slug = "Use lowercase letters, numbers and single hyphens, up to 60 characters";
    if (!value("businessCategory")) errors.businessCategory = "Choose what you mainly sell";
    if (!value("description")) errors.description = "Describe your business";
    else if (value("description").length < MIN_DESCRIPTION) errors.description = `Write at least ${MIN_DESCRIPTION} characters so shoppers know what you offer`;
    else tooLong("description", "Description");
    if (!value("businessPhone")) errors.businessPhone = "Enter a phone number customers and GreenFarm can reach";
    else if (!validPhone(value("businessPhone"))) errors.businessPhone = "Enter a valid phone number, e.g. 024 123 4567";
    if (value("whatsapp") && !validPhone(value("whatsapp"))) errors.whatsapp = "Enter a valid WhatsApp number, or leave it empty";
    tooLong("registrationNumber", "Registration number");
  }
  if (step === 3) {
    if (!ghanaRegions.includes(value("region"))) errors.region = "Choose your region";
    if (!value("city")) errors.city = "Enter your city or town";
    else tooLong("city", "City or town");
    if (!value("address")) errors.address = "Enter where your business is";
    else tooLong("address", "Business address");
    if (value("digitalAddress") && !digitalAddressPattern.test(value("digitalAddress").toUpperCase())) errors.digitalAddress = "Use the GhanaPost GPS format, e.g. GA-123-4567";
    tooLong("pickupNotes", "Pickup directions");
  }
  return errors;
}

/** The first step with a problem, checking every step with fields (used before submitting). */
export function firstIncompleteStep(data: ApplicationData) {
  for (const step of [2, 3]) if (Object.keys(stepErrors(step, data)).length) return step;
  return null;
}

/** A file size for people: "820 KB", "1.4 MB". */
export function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
