/**
 * DirectionsButton: "Get directions" for a rider. It opens the road inside GreenFarm, from where the rider is now to the
 * seller or the customer. Only "Follow in Google Maps" on that screen opens the Google Maps app. Module:
 * components/Delivery; used by the rider's dashboard, the Deliveries page and one delivery's page.
 *
 * The phone is asked for its position when the button is tapped. When it says no, or finds nothing, the map shows the
 * place alone and says why. Google gets that position and the address, never a name or a phone number.
 * Props: kind and name (the title: "Pickup · Accra Fresh"), address, className, children (other words than the usual).
 */
import { useEffect, useState, type ReactNode } from "react";
import { LocateFixed, Navigation } from "lucide-react";
import MapScreen from "../map/MapScreen";
import { roadMap, routeDirections, type Position } from "../../utils/delivery";
import { findMe } from "../../utils/locationShare";

interface Place { kind: "Pickup" | "Drop-off"; name: string; address: string }

function Road({ kind, name, address, onClose }: Place & { onClose: () => void }) {
  // undefined: still looking. null: the phone didn't say.
  const [from, setFrom] = useState<Position | null | undefined>(undefined);
  const [looks, setLooks] = useState(1);
  useEffect(() => {
    let open = true;
    void findMe().then((found) => { if (open) setFrom(found); });
    return () => { open = false; };
  }, [looks]);

  return (
    <MapScreen menuBelow onClose={onClose} title={`${kind} · ${name}`} address={address} waiting="Finding where you are…"
      src={from === undefined ? "" : roadMap(address, from)}
      note={from === null ? "This phone didn't say where you are, so only the place is shown. Allow location for GreenFarm, then tap Update." : undefined}>
      <button type="button" onClick={() => { setFrom(undefined); setLooks(looks + 1); }}><LocateFixed aria-hidden="true" />Update</button>
      <a href={routeDirections([address])} target="_blank" rel="noopener noreferrer"><Navigation aria-hidden="true" />Follow in Google Maps</a>
    </MapScreen>
  );
}

export default function DirectionsButton({ className, children, ...place }: Place & { className?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!place.address) return null;
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" aria-label={`Get directions to ${place.name}`} onClick={() => setOpen(true)}>
        <Navigation aria-hidden="true" />{children ?? "Get Directions"}
      </button>
      {open && <Road {...place} onClose={() => setOpen(false)} />}
    </>
  );
}
