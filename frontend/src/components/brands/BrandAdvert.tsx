/**
 * BrandAdvert: a running paid advert in the store: the whole picture is one link, with "Advertisement" and the brand's
 * name in its corner. Module: brand advertising.
 * - The phone picture up to 767px, the wide one above; copies sized to the screen, a still one for people who want less
 *   movement or to save data. If a copy can't load, the original is tried.
 * - fill: fills its parent (a slide of the home banner). The picture is never cut: a blurred copy fills what is left.
 * - Store pages open here; other websites in a new tab, told apart as paid links (rel="sponsored") for search engines.
 * BrandRow: the advert between two rows of the home page, or nothing.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { BrandPicture } from "../../frontApisRoute/brands";
import { PHONE_PICTURE, WIDE_PICTURE } from "../../frontApisRoute/brands";
import { useBrandPicture } from "../../hooks/useBrandPicture";
import { pictureSet, pictureUrl, stillUrl, wantsStill } from "../../utils/brandPictures";
import styles from "./BrandPicture.module.css";

const PHONE = "(max-width: 767px)";

interface BrandAdvertProps { advert: BrandPicture; fill?: boolean; className?: string; sizes?: string; onLoad?: () => void }

export default function BrandAdvert({ advert, fill = false, className = "", sizes = "(max-width: 767px) 100vw, (min-width: 1786px) 96rem, calc(100vw - 4rem)", onLoad }: BrandAdvertProps) {
  const [still] = useState(wantsStill);
  const [failed, setFailed] = useState(false);
  const { wideImage, phoneImage, alt, link, brand } = advert;
  const backdrop = (url: string) => stillUrl(url, 160);
  const content = (
    <>
      {fill && <picture aria-hidden="true"><source media={PHONE} srcSet={backdrop(phoneImage)} /><img className={styles.backdrop} src={backdrop(wideImage)} alt="" draggable={false} /></picture>}
      <picture>
        <source media={PHONE} srcSet={failed ? phoneImage : pictureSet(phoneImage, still)} sizes={sizes} width={PHONE_PICTURE.width} height={PHONE_PICTURE.height} />
        <img className={styles.shown} src={failed ? wideImage : (still ? stillUrl : pictureUrl)(wideImage, 1280)} {...(!failed && { srcSet: pictureSet(wideImage, still), sizes })} alt={alt}
          width={WIDE_PICTURE.width} height={WIDE_PICTURE.height} loading={fill ? "eager" : "lazy"} decoding="async" draggable={false} onLoad={onLoad} onError={() => setFailed(true)} />
      </picture>
      <span className={styles.label}>Advertisement<span className={styles.brand}> · {brand}</span></span>
    </>
  );
  return <AdvertLink to={link} className={`${fill ? styles.fill : `${styles.frame} ${styles.shape}`} ${className}`}>{content}</AdvertLink>;
}

function AdvertLink({ to, className, children }: { to: string; className: string; children: ReactNode }) {
  if (to.startsWith("/")) return <Link to={to} className={className} draggable={false}>{children}</Link>;
  return <a href={to} target="_blank" rel="sponsored noopener noreferrer" className={className} draggable={false}>{children}<span className="sr-only"> (opens in a new tab)</span></a>;
}

export function BrandRow() {
  const advert = useBrandPicture("home-row");
  return advert && <aside aria-label="Advertisement"><BrandAdvert key={advert.id} advert={advert} /></aside>;
}
