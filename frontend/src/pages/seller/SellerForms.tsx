/**
 * Shared seller form styles and controls (SellerField, sellerCard, sellerButton) for the seller pages outside the
 * workspace: the business picker (SellerDashboard.tsx). The application form that also used them
 * (pages/SellerApplication.tsx) was replaced in Seller Center Phase B by the guided pages/sellerCenter/SellerApply.tsx.
 * Module: pages/seller. No API calls, state or hooks; reusable.
 *
 * Phase 9 moved the forms that lived here into full workspace pages built on the admin components: the first-listing
 * form became SellerProductForm.tsx, and the business profile form became SellerBusinessProfile.tsx.
 * Security: none here; the pages that use these controls rely on the server to validate and authorize every request.
 */
import type { ComponentProps } from "react";

export const sellerCard =
  "rounded-2xl border border-app-green/15 bg-white p-5 sm:p-6";
export const sellerButton =
  "inline-flex items-center justify-center rounded-lg bg-app-green px-4 py-2.5 font-semibold text-white hover:opacity-90 disabled:opacity-60";
const inputStyle =
  "w-full rounded-lg border border-app-green/30 bg-white p-2.5 focus-visible:outline-2 focus-visible:outline-app-green";

/** A labeled input that accepts normal React input props. */
export function SellerField({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="block space-y-1">
      <span>{label}</span>
      <input {...props} className={inputStyle} />
    </label>
  );
}
