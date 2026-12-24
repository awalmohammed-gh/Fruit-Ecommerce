/**
 * useActiveDeliveries: the signed-in partner's open deliveries (most urgent first) and their counts. The list loads again
 * within seconds of any change to the rider's own deliveries (hooks/useLiveChanges.ts), so new assignments appear
 * without a reload, and every 5 seconds while the partner waits at a door for the customer's money (a mobile money
 * payment on their order page). The counts also follow the 30-second refresh, since cash handed in to the office
 * changes them without changing a delivery. Module: pages/delivery.
 * Options: liveSummary (also keep the summary counts live). API: deliveryApi.active and summary.
 */
import { useMemo } from "react";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";
import { riderLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { usePartnerAuth } from "../../context/PartnerAuthContext";
import { byUrgency } from "../../utils/delivery";
import { awaitingPayment } from "../../utils/doorPayment";

const REFRESH_EVERY = 30_000;
const AT_THE_DOOR = 5_000;

// The partner's open deliveries (most urgent first) and their counts, kept current without a manual reload.
export function useActiveDeliveries({ liveSummary = true } = {}) {
  const owner = usePartnerAuth().partner?._id ?? null;
  const deliveries = useResource(owner && `partner-deliveries:${owner}`, deliveryApi.active, owner);
  const summary = useResource(owner && `partner-summary:${owner}`, deliveryApi.summary, owner);
  const list = useMemo(() => [...(deliveries.data?.deliveries ?? [])].sort(byUrgency), [deliveries.data]);

  const waiting = list.some(awaitingPayment);

  const { reload: reloadDeliveries } = deliveries, { reload: reloadSummary } = summary;
  useLiveChanges(riderLive(owner ?? undefined), "deliveries", () => { reloadDeliveries(); if (liveSummary) reloadSummary(); });
  useVisiblePolling(reloadDeliveries, AT_THE_DOOR, waiting);
  useVisiblePolling(reloadSummary, REFRESH_EVERY, liveSummary);

  return {
    deliveries: list,
    summary: summary.data?.summary ?? null,
    loaded: deliveries.data !== null,
    error: deliveries.data ? null : deliveries.error,
    /** The counts and cash couldn't be loaded, and there are none from before to show. */
    summaryError: summary.data ? null : summary.error,
    reload: () => { deliveries.reload(); summary.reload(); },
  };
}
