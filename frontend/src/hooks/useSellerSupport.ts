/**
 * GreenFarm's seller support contacts (seller onboarding redesign). Module: seller onboarding.
 * Used by layout/SellerOnboardingLayout.tsx (the Help panel), pages/sellerCenter/SellerStatus.tsx and the seller sidebar
 * (pages/seller/SellerLayout.tsx).
 * The phone and email are the store's own (admin settings, via useSiteContent), with the store footer's defaults.
 * Security: none; public contact details.
 */
import { useSiteContent } from "./useSiteContent";

export function useSellerSupport() {
  const store = useSiteContent().data?.store;
  const phone = store?.phone || "024 152 9904";
  return { phone, phoneHref: `tel:${phone.replace(/[^\d+]/g, "")}`, email: store?.email || "info@greenfarm.com" };
}
