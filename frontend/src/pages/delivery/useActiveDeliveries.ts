/**
 * useActiveDeliveries: the signed-in partner's open deliveries (most urgent first) and their counts, refreshed every
 * 30 seconds while the tab is visible, so new assignments appear without a reload. Module: pages/delivery.
 * Options: liveSummary (also keep the summary counts live). API: deliveryApi.active and summary.
 */
import { useMemo } from "react";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";
import { byUrgency } from "../../utils/delivery";

const REFRESH_EVERY = 30_000;

// The partner's open deliveries (most urgent first) and their counts, refreshed every 30 seconds
// so new assignments appear without a manual reload.
export function useActiveDeliveries({ liveSummary = true } = {}) {
  const deliveries = useResource("partner-deliveries", () => deliveryApi.active());
  const summary = useResource("partner-summary", () => deliveryApi.summary());
  const list = useMemo(() => [...(deliveries.data?.deliveries ?? [])].sort(byUrgency), [deliveries.data]);

  useVisiblePolling(deliveries.reload, REFRESH_EVERY);
  useVisiblePolling(summary.reload, REFRESH_EVERY, liveSummary);

  return {
    deliveries: list,
    summary: summary.data?.summary ?? null,
    loaded: deliveries.data !== null,
    error: deliveries.data ? null : deliveries.error,
    reload: () => { deliveries.reload(); summary.reload(); },
  };
}
