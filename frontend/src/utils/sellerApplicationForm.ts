/**
 * The seller onboarding form's rules (seller onboarding redesign). Feature: seller onboarding.
 * Pure functions with no imports, used by pages/sellerCenter/SellerApply.tsx, its step components, the status page
 * and the admin review page, and unit-tested in tests/seller-application.test.ts.
 * - The steps (six sections and the review), their labels, and the choice lists with their labels.
 * - validate<Section>(values): the messages to show under each field before "Continue". They mirror the server's
 *   rules (backend/services/sellerApplication.ts) so most mistakes are caught on the spot, but the server checks
 *   every step again and decides completeness itself; this is a convenience, not a safeguard.
 * - stepAllowed: which steps the step list lets the applicant open (no skipping ahead past an unfinished step, and
 *   only the flagged sections when GreenFarm asked for changes). The server refuses edits outside those anyway.
 * - Helpers: slugFromName, slugInput, followsName, usableSlug, validPhone, fileSize, maskIdentifier. ghanaRegions mirrors
 *   backend/config/regions.ts.
 * Security: none here; nothing in the browser decides who may sell.
 */

export const sections = ["account", "business", "location", "categories", "verification", "agreements"] as const;
export type Section = typeof sections[number];
export const REVIEW_STEP = sections.length + 1;

export const steps: { id: number; section: Section | "review"; title: string; hint: string }[] = [
  { id: 1, section: "account", title: "Account", hint: "Your details and email" },
  { id: 2, section: "business", title: "Business information", hint: "Name, type and branding" },
  { id: 3, section: "location", title: "Address and contact", hint: "Where to find and reach you" },
  { id: 4, section: "categories", title: "Product categories", hint: "What you will sell" },
  { id: 5, section: "verification", title: "Verification", hint: "Owner ID and documents" },
  { id: 6, section: "agreements", title: "Agreements", hint: "Seller policies" },
  { id: 7, section: "review", title: "Review and submit", hint: "Check and send" },
];
export const sectionLabels: Record<Section, string> = {
  account: "Account information",
  business: "Business information",
  location: "Business address and contact",
  categories: "Product categories",
  verification: "Identity and business verification",
  agreements: "Seller agreements",
};
export const stepOf = (section: Section) => sections.indexOf(section) + 1;

export const businessTypes = [
  { value: "individual", label: "Individual seller", text: "You sell in your own name, for example a farmer or home cook." },
  { value: "sole_proprietorship", label: "Sole proprietorship", text: "A business owned and run by one person, with or without a registered business name." },
  { value: "registered_company", label: "Registered company", text: "A limited company registered with the Office of the Registrar of Companies." },
  { value: "partnership", label: "Partnership", text: "Two or more partners who own and run the business together." },
  { value: "cooperative", label: "Cooperative", text: "A farmers' or producers' cooperative owned by its members." },
] as const;
export type BusinessType = typeof businessTypes[number]["value"];
export const registrationStatuses = [
  { value: "registered", label: "Registered" },
  { value: "in_progress", label: "Registration in progress" },
  { value: "not_registered", label: "Not registered" },
] as const;
export const operationTypes = [
  { value: "physical_shop", label: "Physical shop" },
  { value: "warehouse", label: "Warehouse" },
  { value: "farm", label: "Farm" },
  { value: "home", label: "Home" },
  { value: "online", label: "Online only" },
] as const;
export const idTypes = [
  { value: "ghana_card", label: "Ghana Card", example: "GHA-123456789-0", pattern: /^GHA-\d{9}-\d$/ },
  { value: "passport", label: "Passport", example: "G1234567", pattern: /^[A-Z]{1,2}\d{6,8}$/ },
  { value: "drivers_licence", label: "Driver's licence", example: "the number printed on the licence", pattern: /^[A-Z0-9-]{6,20}$/ },
  { value: "voter_id", label: "Voter ID", example: "the number printed on the card", pattern: /^[A-Z0-9-]{6,20}$/ },
] as const;
export const documentKinds = ["id-front", "id-back", "business-certificate", "other"] as const;
export type DocumentKind = typeof documentKinds[number];
export const documentLabels: Record<DocumentKind | "ghana-card", string> = {
  "id-front": "ID (front)",
  "id-back": "ID (back)",
  "business-certificate": "Business registration certificate",
  other: "Other supporting document",
  "ghana-card": "Ghana Card",
};
export const labelOf = (list: readonly { value: string; label: string }[], value: string) => list.find((item) => item.value === value)?.label ?? (value || "—");

export const applicationStatusLabels: Record<string, string> = {
  draft: "Draft",
  pending: "Submitted",
  under_review: "Under review",
  changes_requested: "Changes requested",
  approved: "Approved",
  rejected: "Not approved",
};

/** The confirmation shown once an application is submitted (exact wording from the onboarding specification). */
export const SUBMITTED_MESSAGE = "Thank you for applying to become a GreenFarm seller. Your application has been submitted successfully. "
  + "Our team will review your information and notify you once a decision has been made.";

export const ghanaRegions = [
  "Ahafo", "Ashanti", "Bono", "Bono East", "Central", "Eastern", "Greater Accra", "North East", "Northern", "Oti",
  "Savannah", "Upper East", "Upper West", "Volta", "Western", "Western North",
];
export const MIN_DESCRIPTION = 20;
export const MAX_ADDITIONAL_CATEGORIES = 10;
export const DOCUMENT_MAX_BYTES = 4 * 1024 * 1024;
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const COVER_MAX_BYTES = 5 * 1024 * 1024;
export const ghanaDigitalAddress = /^[A-Z]{2}-\d{3,4}-\d{4}$/;
export const ghanaTin = /^(?:[PCGQV]\d{10}|GHA-\d{9}-\d)$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type FieldErrors = Record<string, string>;
export interface AccountValues { fullName: string; phone: string }
export interface BusinessValues {
  name: string; slug: string; type: string; description: string; registrationStatus: string; registrationNumber: string; tin: string; memberCount: string;
}
export interface LocationValues {
  country: string; region: string; city: string; address: string; digitalAddress: string; operationType: string; pickupNotes: string;
  businessPhone: string; whatsapp: string; businessEmail: string; alternativePhone: string;
}
export interface CategoryValues { primary: string; additional: string[] }
export interface VerificationValues { legalName: string; idType: string; idNumber: string }

/** Same rule as the server: digits, spaces, +, (), . and -, with 7–15 digits. */
export function validPhone(value: string) {
  const digits = value.replace(/\D/g, "").length;
  return /^[+\d\s().-]+$/.test(value) && digits >= 7 && digits <= 15;
}
/** The suggested shop address: the business name in lowercase words joined by hyphens. */
export function slugFromName(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f']/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 60).replace(/-+$/, "");
}
/**
 * Tidies a shop address as it's typed: lowercase, accents and apostrophes dropped, anything else that isn't a letter
 * or digit becomes one hyphen. A hyphen at the end is kept so the next word can be typed after it.
 */
export function slugInput(text: string) {
  return text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f']/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 60);
}
/**
 * Whether the shop address is still the one made from the business name: empty, the name's address, or the name's
 * address with -2 … -9 that GreenFarm suggested because the plain one was taken. While true, the address keeps
 * following the name.
 */
export function followsName(slug: string, name: string) {
  const base = slugFromName(name);
  return slug === "" || slug === base || (base !== "" && new RegExp(`^${base.slice(0, 58).replace(/-+$/, "")}-[2-9]$`).test(slug));
}
export const usableSlug = (slug: string) => slug.length <= 60 && slug !== "greenfarm" && slugPattern.test(slug);
export const needsMemberCount = (type: string) => type === "partnership" || type === "cooperative";
/** A registration certificate is required from registered companies, partnerships and cooperatives that are registered. */
export const needsCertificate = (type: string, registrationStatus: string) =>
  ["registered_company", "partnership", "cooperative"].includes(type) && registrationStatus === "registered";

export function validateAccount(values: AccountValues, emailVerified: boolean): FieldErrors {
  const errors: FieldErrors = {};
  if (values.fullName.trim().length < 2) errors.fullName = "Enter your full name";
  if (!values.phone.trim()) errors.phone = "Enter your phone number";
  else if (!validPhone(values.phone.trim())) errors.phone = "Enter a valid phone number";
  if (!emailVerified) errors.email = "Confirm your email address with the code we send you";
  return errors;
}

export function validateBusiness(values: BusinessValues): FieldErrors {
  const errors: FieldErrors = {};
  if (values.name.trim().length < 2) errors.name = "Enter your business or shop name";
  const slug = values.slug.trim().replace(/-+$/, ""); // a hyphen left at the end while typing is dropped on save
  if (!slug) errors.slug = "Enter a shop address";
  else if (slug === "greenfarm") errors.slug = "That address belongs to GreenFarm. Choose another.";
  else if (!usableSlug(slug)) errors.slug = "Use lowercase letters, numbers and single hyphens";
  if (!values.type) errors.type = "Choose your business type";
  if (values.description.trim().length < MIN_DESCRIPTION) errors.description = `Describe your business in at least ${MIN_DESCRIPTION} characters`;
  if (!values.registrationStatus) errors.registrationStatus = "Choose your registration status";
  if (values.type === "registered_company" && values.registrationStatus && values.registrationStatus !== "registered")
    errors.registrationStatus = "A registered company must be registered";
  if (values.registrationStatus === "registered" && !values.registrationNumber.trim()) errors.registrationNumber = "Enter your business registration number";
  if (needsMemberCount(values.type)) {
    const count = Number(values.memberCount);
    if (!Number.isInteger(count) || count < 2) errors.memberCount = values.type === "partnership" ? "Enter how many partners (at least 2)" : "Enter how many members (at least 2)";
  }
  if (values.tin.trim() && !ghanaTin.test(values.tin.trim().toUpperCase())) errors.tin = "Enter a TIN like P0012345678, or your Ghana Card PIN";
  return errors;
}

export function validateLocation(values: LocationValues): FieldErrors {
  const errors: FieldErrors = {};
  if (!values.region) errors.region = "Choose your region";
  if (!values.city.trim()) errors.city = "Enter your city or town";
  if (!values.address.trim()) errors.address = "Enter your business address";
  if (values.digitalAddress.trim() && !ghanaDigitalAddress.test(values.digitalAddress.trim().toUpperCase()))
    errors.digitalAddress = "Enter it as shown on GhanaPost GPS, e.g. GA-123-4567";
  if (!values.operationType) errors.operationType = "Choose where your business operates from";
  if (!validPhone(values.businessPhone.trim())) errors.businessPhone = "Enter a valid business phone number";
  if (!validPhone(values.whatsapp.trim())) errors.whatsapp = "Enter a valid WhatsApp number";
  if (!emailPattern.test(values.businessEmail.trim())) errors.businessEmail = "Enter a valid business email address";
  if (values.alternativePhone.trim() && !validPhone(values.alternativePhone.trim())) errors.alternativePhone = "Enter a valid phone number, or leave it empty";
  return errors;
}

export function validateCategories(values: CategoryValues): FieldErrors {
  const errors: FieldErrors = {};
  if (!values.primary) errors.primary = "Choose your main category";
  if (values.additional.length > MAX_ADDITIONAL_CATEGORIES) errors.additional = `Choose at most ${MAX_ADDITIONAL_CATEGORIES} additional categories`;
  return errors;
}

export function validateVerification(values: VerificationValues, documents: string[], business: Pick<BusinessValues, "type" | "registrationStatus">): FieldErrors {
  const errors: FieldErrors = {};
  if (values.legalName.trim().length < 2) errors.legalName = "Enter the owner's legal name as it appears on the ID";
  const type = idTypes.find((item) => item.value === values.idType);
  if (!type) errors.idType = "Choose the type of ID";
  const number = values.idNumber.trim().toUpperCase().replace(/\s+/g, "");
  if (!number) errors.idNumber = "Enter the ID number";
  else if (type && !type.pattern.test(number)) errors.idNumber = `Enter the number exactly as printed, e.g. ${type.example}`;
  if (!documents.includes("id-front")) errors["id-front"] = "Upload a photo or scan of the ID";
  if (needsCertificate(business.type, business.registrationStatus) && !documents.includes("business-certificate"))
    errors["business-certificate"] = "Upload your business registration certificate";
  return errors;
}

export function validateAgreements(accepted: string[], all: string[]): FieldErrors {
  return all.every((key) => accepted.includes(key)) ? {} : { agreements: "Read and accept every agreement to continue" };
}

/**
 * Whether the step list may open `step`. A draft may open any step up to the first unfinished one (and the review
 * only when all are complete); an application with changes requested may open only the flagged sections and the
 * review. Other statuses can't open the form at all.
 */
export function stepAllowed(step: number, application: { status: string; nextStep: number; editableSections: string[] }) {
  if (application.status === "draft") return step <= application.nextStep;
  if (application.status === "changes_requested") return step === REVIEW_STEP || application.editableSections.includes(sections[step - 1] ?? "");
  return false;
}

/** File sizes for people: "820 KB", "1.4 MB". */
export function fileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
/** Shows only the last four characters of an identifier, for the review page. */
export const maskIdentifier = (value: string) => (value ? `${"•".repeat(Math.max(0, value.length - 4))}${value.slice(-4)}` : "");
/** Checks a picked file against a list of MIME types and a size limit; returns an error message or "". */
export function fileProblem(file: { type: string; size: number }, types: string[], maxBytes: number, typeLabel: string) {
  if (!types.includes(file.type)) return `Choose a ${typeLabel} file`;
  if (file.size > maxBytes) return `The file must be ${fileSize(maxBytes)} or smaller`;
  return "";
}
