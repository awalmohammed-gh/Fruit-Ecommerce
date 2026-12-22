/**
 * AdvertPreview: a brand's advert at both sizes, exactly as components/brands/BrandPicture draws it for the store.
 * Module: pages/admin/brands. Used by the campaign form and the campaign's own dialog. No state and no requests.
 */
import BrandPicture from "../../../components/brands/BrandPicture";
import styles from "./brands.module.css";

interface AdvertPreviewProps { wideImage: string; phoneImage: string; alt: string; brand: string }

export default function AdvertPreview({ wideImage, phoneImage, alt, brand }: AdvertPreviewProps) {
  return (
    <div className={styles.preview}>
      <figure><BrandPicture src={wideImage} alt={alt} brand={brand} /><figcaption>Computers and tablets</figcaption></figure>
      <figure><BrandPicture phone src={phoneImage} alt={alt} brand={brand} /><figcaption>Phones</figcaption></figure>
    </div>
  );
}
