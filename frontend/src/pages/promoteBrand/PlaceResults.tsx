/**
 * PlaceResults: the places an advert was bought for, each with a small drawing of the page and how often it was seen and
 * opened there; the one seen most says so. Module: promoteBrand. Used by BrandResults.tsx.
 * Props: places (all it was bought for), counted (only those with a view or a click).
 */
import { placeName, type BrandPlace, type ResultsView } from "../../frontApisRoute/brands";
import { times } from "../../utils/brandResults";
import PlaceSketch from "./PlaceSketch";
import styles from "./BrandResults.module.css";

export default function PlaceResults({ places, counted }: { places: BrandPlace[]; counted: ResultsView["results"]["places"] }) {
  const rows = places.map((place) => counted.find((row) => row.place === place) ?? { place, views: 0, clicks: 0 }).sort((one, two) => two.views - one.views);
  const most = rows[0]?.views ?? 0, several = rows.length > 1;
  return (
    <section className={styles.card} aria-labelledby="by-place">
      <div className={styles.cardHead}><h2 id="by-place">{several ? "Which place works best" : "Where it shows"}</h2></div>
      <ul className={styles.placeList}>
        {rows.map((row, index) => (
          <li key={row.place}>
            <PlaceSketch places={[row.place]} />
            <div>
              <p className={styles.placeName}>{placeName(row.place)}{several && index === 0 && most > 0 && <span className={`${styles.tag} ${styles.bestTag}`}>Seen most</span>}</p>
              {several && <span className={styles.meter} aria-hidden="true"><span style={{ width: `${most ? (row.views / most) * 100 : 0}%` }} /></span>}
              <p className={styles.small}>Seen {times(row.views)}, opened {times(row.clicks)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
