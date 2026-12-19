/**
 * The onboarding form's values and how they map to and from the server (seller onboarding redesign).
 * Module: seller onboarding. Used by pages/sellerCenter/SellerApply.tsx and the step components in this folder.
 * - WizardValues: what the applicant is editing, one object per section (strings, so inputs stay controlled).
 * - valuesFrom(application): the form values from the server's applicant view (GET /api/vendors/application).
 * - payloadOf(section, values): the body "data" for PUT /api/vendors/application/sections/:section.
 * - errorsOf(step, values, application, agreementKeys): the field messages before "Continue", from the rules in
 *   utils/sellerApplicationForm.ts. The server checks everything again.
 * - fieldLimits: the server's maximum lengths (backend/services/sellerApplication.ts).
 * Security: none here.
 */
import type { SellerApplication } from "../../../frontApisRoute/sellerApplication";
import {
  validateAccount, validateAgreements, validateBusiness, validateCategories, validateLocation, validateVerification,
  type AccountValues, type BusinessValues, type CategoryValues, type FieldErrors, type LocationValues, type Section, type VerificationValues,
} from "../../../utils/sellerApplicationForm";

export interface WizardValues {
  account: AccountValues;
  business: BusinessValues;
  location: LocationValues;
  categories: CategoryValues;
  verification: VerificationValues;
  agreements: string[];
}

export const fieldLimits = {
  fullName: 100, phone: 25, name: 120, slug: 60, description: 1000, registrationNumber: 100, tin: 20, memberCount: 6,
  city: 70, address: 200, digitalAddress: 20, pickupNotes: 300, email: 254, legalName: 100, idNumber: 30,
};

/** The form values from the applicant view. */
export function valuesFrom(application: SellerApplication): WizardValues {
  const { account, business, location, categories, verification, agreements } = application;
  return {
    account: { fullName: account.fullName, phone: account.phone },
    business: {
      name: business.name, slug: business.slug, type: business.type, description: business.description,
      registrationStatus: business.registrationStatus, registrationNumber: business.registrationNumber, tin: business.tin,
      memberCount: business.memberCount === null ? "" : String(business.memberCount),
    },
    location: {
      country: location.country || "GH", region: location.region, city: location.city, address: location.address,
      digitalAddress: location.digitalAddress, operationType: location.operationType, pickupNotes: location.pickupNotes,
      businessPhone: location.businessPhone, whatsapp: location.whatsapp, businessEmail: location.businessEmail,
      alternativePhone: location.alternativePhone,
    },
    categories: { primary: categories.primary, additional: [...categories.additional] },
    verification: { legalName: verification.legalName, idType: verification.idType, idNumber: verification.idNumber },
    agreements: [...agreements.accepted],
  };
}

/** The body "data" for saving one section. */
export function payloadOf(section: Section, values: WizardValues): Record<string, unknown> {
  if (section === "agreements") return { accepted: values.agreements };
  if (section === "business") return { ...values.business, slug: values.business.slug.replace(/-+$/, ""), memberCount: values.business.memberCount.trim() };
  return { ...values[section] };
}

/** Field messages for the step about to be left with "Continue" ({} when it looks complete). */
export function errorsOf(section: Section, values: WizardValues, application: SellerApplication, agreementKeys: string[]): FieldErrors {
  switch (section) {
    case "account": return validateAccount(values.account, application.account.emailVerified);
    case "business": return validateBusiness(values.business);
    case "location": return validateLocation(values.location);
    case "categories": return validateCategories(values.categories);
    case "verification":
      return validateVerification(values.verification, application.verification.documents.map((item) => item.kind), values.business);
    case "agreements": return validateAgreements(values.agreements, agreementKeys);
  }
}

/** True when the applicant changed `section` since it was loaded or saved. */
export const sectionChanged = (section: Section, values: WizardValues, saved: WizardValues) =>
  JSON.stringify(payloadOf(section, values)) !== JSON.stringify(payloadOf(section, saved));
