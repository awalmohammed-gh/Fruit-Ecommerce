/**
 * VendorActivityTab: the Activity tab of the admin seller page (/admin/vendors/:vendorId?tab=activity). Phase 15,
 * taken out of pages/admin/AdminVendorDetail.tsx. Module: pages/admin/components.
 *
 * The seller's activity log, newest 100: the seller team's actions ("Seller team") and GreenFarm's (shown with the
 * operator's email), worded by pages/seller/lib/activity.ts. Props: vendorId.
 * API: GET /api/admin/vendors/:vendorId/activity. Shown only with the audit log permission; the server checks it.
 */
import { ClockIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import { EmptyState, ErrorState, LoadingState } from "../../../components/admin/States";
import { platformAdminApi, type VendorActivityEvent } from "../../../frontApisRoute/platformAdmin";
import { useResource } from "../../../hooks/useResource";
import { activityText } from "../../seller/lib/activity";
import { date } from "../lib/format";
import styles from "../AdminVendorDetail.module.css";

/** The seller's activity log, newest first. */
export default function VendorActivityTab({ vendorId }: { vendorId: string }) {
  const result = useResource(`vendor-activity:${vendorId}`, () =>
    platformAdminApi.vendorActivity(vendorId),
    vendorId,
  );
  if (result.error && !result.data)
    return <ErrorState message={result.error} onRetry={result.reload} />;
  if (!result.data) return <LoadingState label="Loading activity" />;
  if (!result.data.activity.length)
    return (
      <Panel>
        <EmptyState icon={ClockIcon} title="No activity yet" />
      </Panel>
    );
  const who = (event: VendorActivityEvent) =>
    event.actor.includes("@") ? event.actor : "Seller team";
  return (
    <Panel
      flush
      title="Activity"
      description="The newest 100 events: the seller team's actions and GreenFarm's."
    >
      <ol className={styles.activity}>
        {result.data.activity.map((event) => (
          <li key={event._id}>
            <span>{activityText(event)}</span>
            <span className={styles.meta}>
              {who(event)} ·{" "}
              <time dateTime={event.createdAt}>
                {date(event.createdAt, true)}
              </time>
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
