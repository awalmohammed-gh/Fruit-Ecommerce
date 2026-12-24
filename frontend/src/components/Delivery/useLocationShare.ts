/**
 * useLocationShare: the rider's live location, always on while they carry an order. Module: components/Delivery; used by
 * every page of the driver workspace (the dashboard, the deliveries list, and KeepLocationOn for the others). The watching
 * itself is utils/locationShare.ts, so going to another page doesn't stop it. DeliveryLayout ends it when the rider signs
 * out or leaves the workspace.
 *
 * The server takes a position only for a delivery that is picked up or on its way, and shows it only to that order's
 * customer. API: PATCH /api/delivery/deliveries/:id/location (deliveryApi.location).
 * Parameters: deliveries (the rider's open ones) and loaded (false until they are known, so an empty list that is only
 * still loading doesn't end it). Returns the state (off, on, blocked) and retry, for after the rider allowed access.
 */
import { useEffect, useSyncExternalStore } from "react";
import toast from "../toast/toast";
import { ApiError } from "../../frontApisRoute/client";
import { deliveryApi, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { createLocationShare } from "../../utils/locationShare";

const share = createLocationShare((id, lat, lng) => deliveryApi.location(id, lat, lng).then(() => true,
  // 404 and 409: finished, or given to someone else. Anything else (no signal) is tried again with the next position.
  (error: unknown) => !(error instanceof ApiError && (error.status === 404 || error.status === 409))),
() => toast.error("Allow location access on this phone so customers can follow their order"));
export const stopLocationShare = share.stop;

export function useLocationShare(deliveries: PartnerDelivery[], loaded: boolean) {
  const state = useSyncExternalStore(share.subscribe, share.state);
  const carried = deliveries.filter(({ status }) => status === "Picked Up" || status === "On The Way").map(({ _id }) => _id).join(",");
  useEffect(() => { if (loaded) share.carry(carried ? carried.split(",") : []); }, [carried, loaded]);
  return { state, retry: share.start };
}
