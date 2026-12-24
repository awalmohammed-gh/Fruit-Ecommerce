/**
 * useLocationShare: the rider's live location switch, the same one on every page of the driver workspace. Module:
 * components/Delivery; used by the dashboard and the deliveries list. The watching itself is utils/locationShare.ts, so
 * going to another page doesn't stop it. DeliveryLayout ends it when the rider signs out or leaves the workspace.
 *
 * Only possible while something is picked up or on its way; the server shares the position only with that order's
 * customer. API: PATCH /api/delivery/deliveries/:id/location (deliveryApi.location).
 * Parameters: deliveries (the rider's open ones) and loaded (false until they are known, so an empty list that is only
 * still loading doesn't switch it off).
 */
import { useEffect, useSyncExternalStore } from "react";
import toast from "../toast/toast";
import { ApiError } from "../../frontApisRoute/client";
import { deliveryApi, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { createLocationShare } from "../../utils/locationShare";

const share = createLocationShare((id, lat, lng) => deliveryApi.location(id, lat, lng).then(() => true,
  // 404 and 409: finished, or given to someone else. Anything else (no signal) is tried again with the next position.
  (error: unknown) => !(error instanceof ApiError && (error.status === 404 || error.status === 409))));
export const stopLocationShare = share.stop;

export function useLocationShare(deliveries: PartnerDelivery[], loaded: boolean) {
  const sharing = useSyncExternalStore(share.subscribe, share.isSharing);
  const carried = deliveries.filter(({ status }) => status === "Picked Up" || status === "On The Way").map(({ _id }) => _id).join(",");
  useEffect(() => { if (loaded) share.carry(carried ? carried.split(",") : []); }, [carried, loaded]);

  const toggle = () => {
    if (sharing) return share.stop();
    if (!("geolocation" in navigator)) return toast.error("This device can't share its location");
    share.start(() => toast.error("Allow location access on this phone to share your position"));
  };
  return { available: carried !== "", sharing, toggle };
}
