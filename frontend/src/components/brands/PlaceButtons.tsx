/**
 * PlaceButtons: the three places a brand's picture can stand in, as buttons that send the example store there. Module:
 * brand advertising. Used beside StoreStage.tsx by the home page's BrandInvite and by the page for brands.
 * Props: place (the lit one), moving (the tour runs by itself: a line fills until the next place), onChoose, and hints
 * (also say in a sentence where it is).
 */
import { BRAND_PLACES, type BrandPlace } from "../../frontApisRoute/brands";
import styles from "./PlaceButtons.module.css";

export default function PlaceButtons({ place, moving, onChoose, hints = false }: { place: BrandPlace | null; moving: boolean; onChoose: (place: BrandPlace) => void; hints?: boolean }) {
  return (
    <div role="group" aria-label="Where your brand can show" className={styles.places} data-hints={hints}>
      {BRAND_PLACES.map(({ value, label, hint }) => (
        <button key={value} type="button" aria-pressed={place === value} data-moving={moving} onClick={() => onChoose(value)}>
          <strong>{label}</strong>{hints && <span>{hint}</span>}
        </button>
      ))}
    </div>
  );
}
