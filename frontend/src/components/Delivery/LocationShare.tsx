/**
 * Live location sharing for delivery partners. Module: components/Delivery; used by the delivery dashboard.
 *
 * useLocationShare(deliveries) watches the phone's position (with permission) while a delivery is on its way and sends
 * it to the server, which shares it only with that order's customer. LocationShare is the on/off switch. Several
 * controls on the page share one watcher.
 * API: PATCH /api/delivery/deliveries/:id/location (deliveryApi.location).
 */
import { useEffect, useRef, useState } from "react";
import { NavigationIcon } from "lucide-react";
import toast from "../toast/toast";
import { deliveryApi, type PartnerDelivery } from "../../frontApisRoute/delivery";

const SEND_EVERY = 15_000;

// Multiple controls on the dashboard use one watcher and share the same setting.
// eslint-disable-next-line react-refresh/only-export-components
export function useLocationShare(deliveries: PartnerDelivery[]) {
  const [sharing, setSharing] = useState(false);
  const carrying = deliveries.filter((delivery) => delivery.status === "Picked Up" || delivery.status === "On The Way").map((delivery) => delivery._id);
  const available = carrying.length > 0;
  const carryingRef = useRef<string[]>([]);
  useEffect(() => { carryingRef.current = carrying; });

  useEffect(() => {
    if (!sharing || !available) return;
    let lastSent = 0;
    const watch = navigator.geolocation.watchPosition(
      (position) => {
        if (Date.now() - lastSent < SEND_EVERY) return;
        lastSent = Date.now();
        for (const id of carryingRef.current) deliveryApi.location(id, position.coords.latitude, position.coords.longitude).catch(() => {});
      },
      () => { toast.error("Allow location access to share your position with customers"); setSharing(false); },
      { enableHighAccuracy: true, maximumAge: 10_000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [sharing, available]);

  const toggle = () => {
    if (!available) return;
    if (!("geolocation" in navigator)) {
      toast.error("This device can't share its location");
      return;
    }
    setSharing((value) => !value);
  };

  return { available, sharing: sharing && available, toggle };
}

export default function LocationShare({ deliveries }: { deliveries: PartnerDelivery[] }) {
  const { available, sharing, toggle } = useLocationShare(deliveries);
  if (!available) return null;
  return (
    <button type="button" onClick={toggle} aria-pressed={sharing}
      className={`h-10 px-3.5 text-ui-button font-semibold rounded-xl flex items-center gap-2 ${sharing ? "bg-app-green text-white" : "bg-white border border-app-border text-zinc-700 hover:bg-app-cream"}`}>
      <NavigationIcon className={`size-4 ${sharing ? "animate-pulse" : ""}`} aria-hidden="true" />
      {sharing ? "Sharing location" : "Share location"}
    </button>
  );
}
