/**
 * RouteMap: the road from the pickup to the drop-off on a Google map, as wide as the delivery card. Module:
 * pages/delivery/dashboard; used by CurrentStop.
 *
 * The map loads from Google only when the rider opens it, so the customer's address isn't sent there on every visit.
 * "Full screen" grows the same map over the page, so it doesn't load again, and leaves the phone's bottom menu showing
 * and working. It is a native popover: unlike a modal dialog it doesn't lock the rest of the page, and Escape, an Android
 * phone's back button or a tap on the menu closes it. A browser too old for popovers still grows it, from the styles.
 * The iframe's sandbox lets the map work, but not open other pages or the Google Maps app when a rider taps something on
 * it by accident. Only "Follow in Google Maps" does that: turn-by-turn directions from where the rider is, without the
 * places collected already.
 * Props: places (utils/riderRun.ts routePlaces), goTo (the place to go to now), customer (their name).
 */
import { useRef, useState } from "react";
import { Map as MapIcon, Maximize2, Navigation, X } from "lucide-react";
import { routeDirections, routeMap } from "../../../utils/delivery";
import type { RoutePlace } from "../../../utils/riderRun";
import styles from "../DeliveryDashboard.module.css";

export default function RouteMap({ places, goTo, customer }: { places: RoutePlace[]; goTo?: RoutePlace; customer: string }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const known = places.filter((place) => place.address);
  if (!known.length) return null;

  const grow = () => { setFull(true); box.current?.showPopover?.(); };
  const shrink = () => { setFull(false); box.current?.hidePopover?.(); };

  return (
    <section className={styles.map} aria-label="Route on the map">
      <div className={styles.mapButtons}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><MapIcon aria-hidden="true" />{open ? "Hide map" : "View route on map"}</button>
        {open && <>
          <button type="button" onClick={grow}><Maximize2 aria-hidden="true" />Full screen</button>
          <a href={routeDirections(known.filter((place) => !place.done).map((place) => place.address))} target="_blank" rel="noopener noreferrer"><Navigation aria-hidden="true" />Follow in Google Maps</a>
        </>}
      </div>
      {open && <>
        <div ref={box} popover="auto" className={styles.mapBox} data-full={full} onToggle={(event) => setFull(event.newState === "open")}>
          {full && <header>
            <p><strong>{goTo ? `${goTo.kind} · ${goTo.name}` : `Drop-off · ${customer}`}</strong><span>{goTo?.address}</span></p>
            <button type="button" onClick={shrink}><X aria-hidden="true" />Close</button>
          </header>}
          {/* Behind the map, so it shows only until Google's page has come. */}
          <small>Loading the map…</small>
          <iframe title="The route from pickup to drop-off" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" src={routeMap(known.map((place) => place.address))} />
        </div>
        {known.length > 1 && <p>White circle: pickup. Red pin: drop-off at {customer}.</p>}
      </>}
    </section>
  );
}
