/**
 * Shared pieces of the admin seller application pages (seller onboarding redesign). Module: admin, seller review.
 * Used by pages/admin/AdminSellerApplications.tsx and AdminSellerApplicationDetail.tsx.
 * - ApplicationBadge: an application's status in the admin badge style.
 * Security: display only.
 */
import Badge, { type Tone } from "../../../components/admin/Badge";
import type { ApplicationStatusValue } from "../../../frontApisRoute/sellerApplication";

const tones: Record<ApplicationStatusValue, Tone> = {
  draft: "neutral", pending: "warning", under_review: "info", changes_requested: "deal", approved: "success", rejected: "danger",
};
const labels: Record<ApplicationStatusValue, string> = {
  draft: "Draft", pending: "Waiting for review", under_review: "Under review", changes_requested: "Changes requested", approved: "Approved", rejected: "Rejected",
};

export function ApplicationBadge({ status }: { status: ApplicationStatusValue }) {
  return <Badge tone={tones[status]}>{labels[status]}</Badge>;
}
