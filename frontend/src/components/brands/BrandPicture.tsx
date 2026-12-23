/**
 * BrandPicture: one paid advert of an outside brand, as the store will show it: the picture with the word
 * "Advertisement" in its corner, so nobody takes it for GreenFarm's own. Module: brand advertising.
 * Used for the previews in Admin → Brand Advertising, on the request page and on the brand's payment page; the store's pages
 * draw BrandAdvert.tsx.
 * Props: src (one of the advert's two pictures), alt (what it says), brand (the brand's name, beside the label), phone
 * (the phone shape). An empty src shows an empty box of the right shape.
 */
import { PHONE_PICTURE, WIDE_PICTURE } from "../../frontApisRoute/brands";
import styles from "./BrandPicture.module.css";

interface BrandPictureProps { src: string; alt: string; brand: string; phone?: boolean }

export default function BrandPicture({ src, alt, brand, phone = false }: BrandPictureProps) {
  const { width, height } = phone ? PHONE_PICTURE : WIDE_PICTURE;
  return (
    <div className={styles.frame} style={{ aspectRatio: `${width} / ${height}` }}>
      {src ? <><img className={styles.backdrop} src={src} alt="" /><img className={styles.shown} src={src} alt={alt} width={width} height={height} decoding="async" /></> : <span className={styles.empty}>No picture yet</span>}
      <span className={styles.label}>Advertisement{brand && <span className={styles.brand}> · {brand}</span>}</span>
    </div>
  );
}
