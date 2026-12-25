/**
 * DeliveryMap: the window with every rider who has an order now, on the map. Module: pages/admin/delivery; loaded only
 * when opened, because the map code is large. Uses react-leaflet with OpenStreetMap pictures, like the customer's map.
 *
 * A rider's phone only shares its place while they are out with an order, so the others are in the list without one.
 * The list and the map belong together: choosing a rider moves the map to them. It asks again every 15 seconds while
 * the window is on the screen. API: deliveryAdminApi.map (needs a delivery permission).
 * Props: onClose, onOpen(delivery id).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { BikeIcon, PhoneIcon } from "lucide-react";
import Modal from "../../../components/admin/Modal";
import { EmptyState, ErrorState, LoadingState } from "../../../components/admin/States";
import { deliveryAdminApi, type RiderOut } from "../../../frontApisRoute/delivery";
import { useResource } from "../../../hooks/useResource";
import { useVisiblePolling } from "../../../hooks/useVisiblePolling";
import { timeAgo } from "../../../utils/actionCenter";
import { deliveryStatusLabel, riderQuiet, TRANSPORT_LABEL } from "../../../utils/delivery";
import { initials } from "../lib/deliveryPage";
import { plural } from "../lib/format";
import styles from "./delivery.module.css";

type Seen = NonNullable<RiderOut["seen"]>;
/** Accra to Bolgatanga: all of Ghana, for when nobody is on the road. */
const GHANA: [number, number] = [7.95, -1.03];
const pin = (letters: string, quiet: boolean, chosen: boolean) => L.divIcon({
  className: [styles.pin, quiet && styles.pinQuiet, chosen && styles.pinChosen].filter(Boolean).join(" "), iconSize: [40, 40], iconAnchor: [20, 20],
  // The letters come from a name, so anything but letters is left out before they become part of the page.
  html: letters.replace(/[^\p{L}]/gu, ""),
});

/** Shows everyone at first, and goes to a rider when they are chosen. It never moves by itself after that. */
function View({ places, to }: { places: Seen[]; to: Seen | null }) {
  const map = useMap();
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current || !places.length) return;
    map.fitBounds(L.latLngBounds(places.map(({ lat, lng }) => [lat, lng])), { padding: [60, 60], maxZoom: 14 });
    shown.current = true;
  }, [map, places]);
  const lat = to?.lat, lng = to?.lng;
  useEffect(() => { if (lat !== undefined && lng !== undefined) map.setView([lat, lng], Math.max(map.getZoom(), 14)); }, [map, lat, lng]);
  return null;
}

export default function DeliveryMap({ onClose, onOpen }: { onClose: () => void; onOpen: (deliveryId: string) => void }) {
  const { data, error, reload } = useResource("delivery-map", deliveryAdminApi.map);
  const refresh = useCallback(() => reload(), [reload]);
  useVisiblePolling(refresh, 15_000);
  const [chosen, setChosen] = useState<string | null>(null);
  const riders = data?.riders ?? [], onMap = riders.filter((rider) => rider.seen);
  const list = [...onMap, ...riders.filter((rider) => !rider.seen)];

  return (
    <Modal open wide onClose={onClose} title="Riders on the road" description={data ? `${plural(onMap.length, "rider")} on the map, ${plural(riders.length, "rider")} with an order` : "Where your riders are now"}>
      {error && !data ? <ErrorState message={error} onRetry={reload} /> : !data ? <LoadingState label="Looking for your riders" /> : (
        <div className={styles.map}>
          <div className={styles.mapArea}>
            <MapContainer center={GHANA} zoom={7}>
              <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
              {onMap.map(({ _id, fullName, seen }) => (
                <Marker key={_id} position={[seen!.lat, seen!.lng]} icon={pin(initials(fullName), riderQuiet(seen!.updatedAt), chosen === _id)} title={fullName} alt={fullName} eventHandlers={{ click: () => setChosen(_id) }}>
                  <Tooltip direction="top" offset={[0, -20]}>{fullName}, seen {timeAgo(seen!.updatedAt)}</Tooltip>
                </Marker>
              ))}
              <View places={onMap.map(({ seen }) => seen!)} to={onMap.find(({ _id }) => _id === chosen)?.seen ?? null} />
            </MapContainer>
          </div>
          {!list.length ? <EmptyState icon={BikeIcon} title="Nobody is out now" text="Riders appear here as soon as they have an order." /> : (
            <ul className={styles.mapList}>
              {list.map(({ _id, fullName, phone, transportType, seen, stops }) => (
                <li key={_id} data-chosen={chosen === _id || undefined}>
                  <button type="button" disabled={!seen} aria-pressed={chosen === _id} onClick={() => setChosen(_id)}>
                    <span className={styles.face} aria-hidden="true">{initials(fullName)}</span>
                    <span><b>{fullName}</b><small data-quiet={(seen && riderQuiet(seen.updatedAt)) || undefined}>{TRANSPORT_LABEL[transportType]} · {seen ? `seen ${timeAgo(seen.updatedAt)}` : "not on the road yet"}</small></span>
                  </button>
                  <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} aria-label={`Call ${fullName}`}><PhoneIcon aria-hidden="true" /></a>
                  <ul>{stops.map((stop) => <li key={stop._id}><button type="button" onClick={() => onOpen(stop._id)}>#{stop.number}</button> {stop.city} <span>{deliveryStatusLabel(stop.status)}</span></li>)}</ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
