/**
 * BoostFlyer: the promotional flyer for Product Boosts and Store Boosts: a picture with real words and buttons on it.
 * Module: components/boosts. Used by the seller's Home page (pages/seller/FlyerSpot.tsx) and, so both always look the
 * same, by the admin's preview (pages/admin/boosts/FlyerPreview.tsx).
 * Its layout follows its own width, not the screen's: picture behind or beside the words when wide, on top when narrow.
 * Props: flyer; hrefOf (where a button goes; without it the buttons are only drawn, for the preview); onClose (shows ×).
 * State: whether the picture failed to load; the flyer is then plain green and still readable. No requests.
 * The words are shown as text, never as HTML.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { MegaphoneIcon, StoreIcon, XIcon } from "lucide-react";
import type { BoostFlyer as Flyer, FlyerButton } from "../../frontApisRoute/boosts";
import { DEFAULT_PICTURE } from "../../utils/boostFlyer";
import { responsiveImage } from "../../utils/links";
import styles from "./BoostFlyer.module.css";

const ICONS = { product: MegaphoneIcon, store: StoreIcon };

interface BoostFlyerProps { flyer: Flyer; hrefOf?: (button: FlyerButton) => string; onClose?: () => void }

export default function BoostFlyer({ flyer, hrefOf, onClose }: BoostFlyerProps) {
  const [broken, setBroken] = useState("");
  const { image, headline, description, buttons } = flyer;
  const picture = !image || broken === image ? "none" : flyer.wide ? "wide" : "side";
  const Title = hrefOf ? "h2" : "h3";
  return (
    <section className={styles.flyer} data-picture={picture} data-own={image !== DEFAULT_PICTURE || undefined} aria-label={headline}>
      {picture !== "none" && (
        <div className={styles.art} aria-hidden="true">
          <img {...responsiveImage(image, 1920, picture === "wide" ? "(max-width: 767px) 130vw, 1180px" : "(max-width: 767px) 100vw, 660px")} alt="" decoding="async" onError={() => setBroken(image)} />
        </div>
      )}
      <div className={styles.body}>
        <Title className={styles.title}>{headline}</Title>
        <p className={styles.text}>{description}</p>
        <div className={styles.buttons}>
          {buttons.map((button, index) => {
            const Icon = ICONS[button.kind], look = `${styles.button} ${index ? styles.second : styles.first}`;
            const inside = <><Icon aria-hidden="true" /> {button.label}</>;
            return hrefOf ? <Link key={button.kind} to={hrefOf(button)} className={look}>{inside}</Link> : <span key={button.kind} className={look}>{inside}</span>;
          })}
        </div>
      </div>
      {onClose && <button type="button" className={styles.close} aria-label="Close this promotion" title="Close this promotion" onClick={onClose}><XIcon aria-hidden="true" /></button>}
    </section>
  );
}
