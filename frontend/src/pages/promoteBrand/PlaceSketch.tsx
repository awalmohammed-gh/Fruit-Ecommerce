/**
 * PlaceSketch: a tiny page with a package's places filled in, so nobody has to imagine them. Module: promoteBrand.
 * Used by the form's package step (Steps.tsx) and the packages on the page for brands (BrandLanding.tsx).
 */
import type { BrandPlace } from "../../frontApisRoute/brands";
import styles from "./PromoteBrand.module.css";

export default function PlaceSketch({ places }: { places: BrandPlace[] }) {
  const on = (place: BrandPlace) => places.includes(place) ? styles.sketchOn : styles.sketchOff;
  const home = places.some((place) => place !== "category");
  return (
    <svg className={styles.sketch} viewBox="0 0 68 52" aria-hidden="true">
      <rect x="1" y="1" width="66" height="50" rx="7" className={styles.sketchPage} />
      {home ? <><rect x="7" y="6" width="54" height="15" rx="2.5" className={on("home-banner")} /><rect x="7" y="24" width="54" height="5" rx="2.5" className={styles.sketchOff} /><rect x="7" y="32" width="54" height="8" rx="2.5" className={on("home-row")} /><rect x="7" y="43" width="54" height="4" rx="2" className={styles.sketchOff} /></>
        : <>{[7, 26, 45].map((x) => <rect key={x} x={x} y="6" width="16" height="12" rx="2.5" className={styles.sketchOff} />)}<rect x="7" y="22" width="54" height="10" rx="2.5" className={on("category")} />{[7, 26, 45].map((x) => <rect key={x} x={x} y="36" width="16" height="11" rx="2.5" className={styles.sketchOff} />)}</>}
    </svg>
  );
}
