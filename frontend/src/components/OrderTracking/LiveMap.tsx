/**
 * LiveMap: on the customer's order page, the map with the rider on it. Module: components/OrderTracking; used by
 * pages/OrderTracking.tsx. Uses react-leaflet with OpenStreetMap pictures.
 *
 * The rider's phone sends its position every 15 seconds while it carries the order, and the page asks for it as often.
 * The map follows the rider until the customer moves it to look around; "Follow the rider" goes back. The line under the
 * title says when the rider was last seen, so an old position never passes for a new one.
 * "See the road to you" opens Google's map with the road, the distance and the time left, inside GreenFarm. Google gets
 * the rider's position and the address only when the customer taps it, never a name or a phone number.
 * Props: order. Shows nothing once the order is delivered or cancelled.
 */
import { useEffect, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LocateFixedIcon, MapPinIcon, RouteIcon } from "lucide-react";
import MapScreen from "../map/MapScreen";
import type { Order } from "../../types";
import { timeAgo } from "../../utils/actionCenter";
import { addressWords, riderQuiet, roadMap, time } from "../../utils/delivery";
import styles from "./LiveMap.module.css";

type Seen = NonNullable<Order["liveLocation"]>;

/** A scooter in a green circle, drawn here so no other site is asked for a picture. */
const riderIcon = L.divIcon({
  className: styles.rider, iconSize: [44, 44], iconAnchor: [22, 22],
  html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.5" cy="17.5" r="2.5"/><circle cx="18.5" cy="17.5" r="2.5"/><path d="M8 17.5h8c0-4-1.5-7.5-3-11h2.5M3 13h7l2 4.5M4 10h4"/></svg>',
});

/** Keeps the map on the rider while `following`, and tells when the customer moves it. */
function Follow({ lat, lng, following, onMoved }: { lat: number; lng: number; following: boolean; onMoved: () => void }) {
  const map = useMap();
  useMapEvents({ dragstart: onMoved });
  useEffect(() => { if (following) map.panTo([lat, lng]); }, [map, lat, lng, following]);
  return null;
}

export default function LiveMap({ order }: { order: Order }) {
  const [following, setFollowing] = useState(true);
  // The position the open road map started from: it must not load again each time the rider moves.
  const [roadFrom, setRoadFrom] = useState<Seen | null>(null);
  const { liveLocation: seen, status, shippingAddress } = order;
  if (status === "Delivered" || status === "Cancelled") return null;

  if (!seen) return (
    <section className={styles.waiting} aria-label="Your rider on the map">
      <MapPinIcon aria-hidden="true" />
      <p>{status === "Out for Delivery" ? "Waiting for your rider's location…" : "Your rider's location appears here once the order is out for delivery."}</p>
    </section>
  );

  const home = addressWords({ line1: shippingAddress.addressLine1, line2: shippingAddress.addressLine2, city: shippingAddress.city, region: shippingAddress.region });
  return (
    <section className={styles.card} aria-labelledby="live-map-title">
      <header>
        <div>
          <h3 id="live-map-title">Where your rider is</h3>
          <p data-quiet={riderQuiet(seen.updatedAt)}>{riderQuiet(seen.updatedAt)
            ? `Last seen ${timeAgo(seen.updatedAt)}. Their phone may have no signal; the map moves again when it does.`
            : `Seen ${timeAgo(seen.updatedAt)}. The map moves with them.`}</p>
        </div>
        <button type="button" aria-haspopup="dialog" onClick={() => setRoadFrom(seen)}><RouteIcon aria-hidden="true" />See the road to you</button>
      </header>
      <div className={styles.map}>
        <MapContainer center={[seen.lat, seen.lng]} zoom={15}>
          <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
          <Marker position={[seen.lat, seen.lng]} icon={riderIcon} title="Your rider" alt="Your rider" interactive={false} />
          <Follow lat={seen.lat} lng={seen.lng} following={following} onMoved={() => setFollowing(false)} />
        </MapContainer>
        {!following && <button type="button" onClick={() => setFollowing(true)}><LocateFixedIcon aria-hidden="true" />Follow the rider</button>}
      </div>
      {roadFrom && <MapScreen title="From your rider to you" address={home} src={roadMap(home, roadFrom)} waiting=""
        note={`From where your rider was at ${time(roadFrom.updatedAt)}.`} onClose={() => setRoadFrom(null)}>
        <button type="button" onClick={() => setRoadFrom(seen)}><LocateFixedIcon aria-hidden="true" />Update</button>
      </MapScreen>}
    </section>
  );
}
