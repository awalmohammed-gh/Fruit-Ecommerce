/**
 * BrandAdvert: a running paid advert in the store: the whole picture is one link, with "Advertisement" and the brand's
 * name in its corner. Module: brand advertising.
 * - The phone picture up to 767px, the wide one above; copies sized to the screen, a still one for people who want less
 *   movement or to save data. If a copy can't load, the original is tried.
 * - fill: fills its parent (a slide of the home banner). The picture is never cut: a blurred copy fills what is left,
 *   also when a brand sent one picture for both shapes.
 * - Counted when half of it has been on the screen for a second, and when it is clicked (utils/brandCounts.ts).
 * - Store pages open here; other websites in a new tab, told apart as paid links (rel="sponsored") for search engines.
 * BrandRow: the advert between two rows of the home page, or nothing.
 */
import { useRef, useState, type MouseEvent, type ReactNode, type Ref } from "react";
import { Link } from "react-router-dom";
import type { ShownPicture } from "../../frontApisRoute/brands";
import { PHONE_PICTURE, WIDE_PICTURE } from "../../frontApisRoute/brands";
import { useBrandPicture } from "../../hooks/useBrandPicture";
import { useSeen } from "../../hooks/useSeen";
import { countPicture } from "../../utils/brandCounts";
import { pictureSet, pictureUrl, stillUrl, wantsStill } from "../../utils/brandPictures";
import styles from "./BrandPicture.module.css";

const PHONE = "(max-width: 767px)";

interface BrandAdvertProps { advert: ShownPicture; fill?: boolean; className?: string; sizes?: string; onLoad?: () => void }

export default function BrandAdvert({ advert, fill = false, className = "", sizes = "(max-width: 767px) 100vw, (min-width: 1786px) 96rem, calc(100vw - 4rem)", onLoad }: BrandAdvertProps) {
  const [still] = useState(wantsStill);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const box = useRef<HTMLAnchorElement>(null);
  useSeen(box, loaded, () => countPicture(advert, "seen"));
  const { wideImage, phoneImage, alt, link, brand } = advert;
  const backdrop = (url: string) => stillUrl(url, 160);
  const content = (
    <>
      <picture aria-hidden="true"><source media={PHONE} srcSet={backdrop(phoneImage)} /><img className={styles.backdrop} src={backdrop(wideImage)} alt="" loading={fill ? "eager" : "lazy"} draggable={false} /></picture>
      <picture>
        <source media={PHONE} srcSet={failed ? phoneImage : pictureSet(phoneImage, still)} sizes={sizes} width={PHONE_PICTURE.width} height={PHONE_PICTURE.height} />
        <img className={styles.shown} src={failed ? wideImage : (still ? stillUrl : pictureUrl)(wideImage, 1280)} {...(!failed && { srcSet: pictureSet(wideImage, still), sizes })} alt={alt}
          width={WIDE_PICTURE.width} height={WIDE_PICTURE.height} loading={fill ? "eager" : "lazy"} decoding="async" draggable={false} onLoad={() => { setLoaded(true); onLoad?.(); }} onError={() => setFailed(true)} />
      </picture>
      <span className={styles.label}>Advertisement<span className={styles.brand}> · {brand}</span></span>
    </>
  );
  return <AdvertLink ref={box} to={link} onOpen={() => countPicture(advert, "opened")} className={`${fill ? styles.fill : `${styles.frame} ${styles.shape}`} ${className}`}>{content}</AdvertLink>;
}

function AdvertLink({ ref, to, onOpen, className, children }: { ref: Ref<HTMLAnchorElement>; to: string; onOpen: () => void; className: string; children: ReactNode }) {
  const clicks = {
    // The home banner cancels the click that ends a swipe: that one opened nothing.
    onClick: (event: MouseEvent) => { if (!event.defaultPrevented) onOpen(); },
    // The mouse wheel's button opens a link in a new tab.
    onAuxClick: (event: MouseEvent) => { if (event.button === 1) onOpen(); },
  };
  if (to.startsWith("/")) return <Link ref={ref} to={to} className={className} draggable={false} {...clicks}>{children}</Link>;
  return <a ref={ref} href={to} {...clicks} target="_blank" rel="sponsored noopener noreferrer" className={className} draggable={false}>{children}<span className="sr-only"> (opens in a new tab)</span></a>;
}

export function BrandRow() {
  const advert = useBrandPicture("home-row");
  return advert && <aside aria-label="Advertisement"><BrandAdvert key={advert.id} advert={advert} /></aside>;
}
