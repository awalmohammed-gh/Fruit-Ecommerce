/**
 * Seller card for the vendor directory (/vendors). Feature: marketplace vendor discovery. Reusable wherever a list
 * of PublicVendor records is the page's main content (its heading is an h2).
 * Props: vendor (public seller data from GET /api/vendors?view=directory, with catalogueStats and up to three
 * product previews). Shows the cover photo (GreenFarm's own store falls back to the market photo), the logo,
 * name with the verified badge, rating from product reviews, location, a short description, the product count,
 * product previews and a "Visit shop" link. Stateless: no hooks or API calls; the parent (pages/VendorDirectory)
 * loads the vendors and handles loading, error and empty states.
 * The card is an <article>, not one large link, because it holds several links (the shop and each previewed
 * product) and links can't be nested. Only public fields are rendered; the server never sends anything else.
 * Also exports VendorLogo, used by the shop header (pages/VendorStore).
 */
import { ArrowRight, MapPin, Package, Star, Store } from "lucide-react";
import { Link } from "react-router-dom";
import type { PublicVendor } from "../../frontApisRoute/vendors";
import { productPath, responsiveImage, sizedImage, vendorPath } from "../../utils/links";
import { VerifiedVendor } from "./VendorLink";

/** The seller's logo in a rounded square, or a shop icon when the seller has no logo. Decorative (empty alt). */
export function VendorLogo({ vendor, size = "md" }: { vendor: PublicVendor; size?: "md" | "lg" }) {
  const box = size === "lg" ? "size-20 sm:size-24 rounded-3xl" : "size-14 rounded-2xl";
  return <span className={`grid ${box} shrink-0 place-items-center overflow-hidden bg-app-cream text-app-green`}>
    {vendor.logo ? <img src={sizedImage(vendor.logo, size === "lg" ? 240 : 160)} alt="" width={size === "lg" ? 96 : 56} height={size === "lg" ? 96 : 56} loading="lazy" className="size-full object-cover" />
      : <Store className="size-6" aria-hidden="true" />}
  </span>;
}

const count = new Intl.NumberFormat("en-GH");

export default function VendorCard({ vendor }: { vendor: PublicVendor }) {
  const profile = vendorPath(vendor.slug);
  const stats = vendor.catalogueStats;
  const cover = vendor.coverImage || (vendor.official ? "/content/market-hero.jpg" : "");
  return (
    <article className="vendor-card">
      <Link to={profile} className="vendor-card-cover" aria-label={`Visit ${vendor.name}`}>
        {cover
          ? <img {...responsiveImage(cover, 800, "(max-width: 639px) 94vw, (max-width: 1023px) 46vw, 30vw")} alt="" loading="lazy" decoding="async" width={800} height={340} />
          : <Store aria-hidden="true" />}
        {vendor.official && <span className="vendor-card-featured"><Star aria-hidden="true" /> Official store</span>}
      </Link>
      <div className="vendor-card-content">
        <div className="vendor-card-identity">
          <div className="vendor-card-logo"><VendorLogo vendor={vendor} /></div>
          <div className="vendor-card-details">
            <h2><Link to={profile}>{vendor.name}</Link>{vendor.verified && <VerifiedVendor />}</h2>
            {stats && stats.reviewCount > 0 && (
              <p className="vendor-card-rating">
                <Star aria-hidden="true" /><strong>{stats.rating.toFixed(1)}</strong>
                <span>({count.format(stats.reviewCount)} product {stats.reviewCount === 1 ? "review" : "reviews"})</span>
              </p>
            )}
            {vendor.location && <p><MapPin aria-hidden="true" /> {vendor.location}</p>}
          </div>
        </div>
        {vendor.description && <p className="vendor-card-description">{vendor.description}</p>}
        {stats && <p className="vendor-card-count"><Package aria-hidden="true" /> {count.format(stats.productCount)} {stats.productCount === 1 ? "product" : "products"}</p>}
        {!!vendor.products?.length && (
          <ul className="vendor-card-previews" aria-label={`Products from ${vendor.name}`}>
            {vendor.products.map(product => (
              <li key={product._id}>
                <Link to={productPath(product)} title={product.name}>
                  <img src={sizedImage(product.image, 240)} alt={product.name} width={150} height={86} loading="lazy" decoding="async" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link to={profile} aria-label={`Visit shop for ${vendor.name}`} className="vendor-card-action">
          Visit shop <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
