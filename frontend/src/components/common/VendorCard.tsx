/**
 * Seller card for the vendor directory's "All Stores" grid (/vendors). Feature: marketplace vendor discovery.
 * Props: vendor (public seller data from GET /api/vendors?view=directory, with catalogueStats and up to three
 * product previews). Stateless: no hooks or API calls; the parent (pages/VendorDirectory) loads the vendors and
 * handles loading, error and empty states. Its heading is an h3, under the page's "All Stores" h2.
 * Vendors page redesign 2 (the owner's picture, 2026-12-26), top to bottom: a cover photo with the round logo
 * overlapping its lower edge and a seal on its right ("Official Store" for GreenFarm's own store, otherwise
 * "Verified" for a verified seller); the name with the rating and its review count on the right; the location; the
 * business category; a two-line description; a row of up to three product photos and a "+N more" tile (the seller's
 * other public listings); and a full-width "View store" button.
 * GreenFarm's own store falls back to the market photo. Its record has no description, category or location saved,
 * so withStoreDefaults (utils/officialStore.ts) fills those in, as on its shop page; independent sellers always show
 * exactly what they saved.
 * The card is an <article>, not one large link, because it holds several links (the shop and each previewed
 * product) and links can't be nested. Only public fields are rendered; the server never sends anything else.
 * Also exports VendorLogo (the shop header, components/vendor/StoreCover, and the followed stores page) and
 * StoreSeal (components/vendor/StoreTile).
 */
import { ArrowRight, BadgeCheck, Crown, MapPin, Star, Store, Tag } from "lucide-react";
import { Link } from "react-router-dom";
import type { PublicVendor } from "../../frontApisRoute/vendors";
import { productPath, responsiveImage, sizedImage, vendorPath } from "../../utils/links";
import { storeCover, withStoreDefaults } from "../../utils/officialStore";

/** The seller's logo in a rounded square, or a shop icon when the seller has no logo. Decorative (empty alt). */
export function VendorLogo({ vendor, size = "md" }: { vendor: PublicVendor; size?: "md" | "lg" }) {
  const box = size === "lg" ? "size-20 sm:size-24 rounded-3xl" : "size-14 rounded-2xl";
  return <span className={`grid ${box} shrink-0 place-items-center overflow-hidden bg-app-cream text-app-green`}>
    {vendor.logo ? <img src={sizedImage(vendor.logo, size === "lg" ? 240 : 160)} alt="" width={size === "lg" ? 96 : 56} height={size === "lg" ? 96 : 56} loading="lazy" className="size-full object-cover" />
      : <Store className="size-6" aria-hidden="true" />}
  </span>;
}

/** "Official Store" for GreenFarm's own store, "Verified" for a verified seller, nothing otherwise. */
export function StoreSeal({ vendor, verified = true }: { vendor: PublicVendor; verified?: boolean }) {
  if (vendor.official) return <span className="store-seal store-seal-official"><Crown aria-hidden="true" /> Official Store</span>;
  return verified && vendor.verified ? <span className="store-seal"><BadgeCheck aria-hidden="true" /> Verified</span> : null;
}

const count = new Intl.NumberFormat("en-GH");

/** "★ 4.5 (97)", read as "4.5 out of 5 from 97 product reviews"; "New store" before the first review. */
export function StoreRating({ vendor }: { vendor: PublicVendor }) {
  const stats = vendor.catalogueStats;
  if (!stats) return null;
  if (stats.reviewCount === 0) return <p className="store-rating store-rating-new">New store</p>;
  return (
    <p className="store-rating">
      <Star aria-hidden="true" /><strong>{stats.rating.toFixed(1)}</strong>
      <span aria-hidden="true">({count.format(stats.reviewCount)})</span>
      <span className="sr-only">out of 5 from {count.format(stats.reviewCount)} product {stats.reviewCount === 1 ? "review" : "reviews"}</span>
    </p>
  );
}

export default function VendorCard({ vendor: saved }: { vendor: PublicVendor }) {
  const vendor = withStoreDefaults(saved);
  const profile = vendorPath(vendor.slug);
  const stats = vendor.catalogueStats;
  const cover = storeCover(vendor);
  const previews = vendor.products ?? [];
  // Listings beyond the previews; the tile links to the shop, where all of them are.
  const more = stats ? Math.max(0, stats.productCount - previews.length) : 0;
  return (
    <article className="vendor-card">
      <div className="vendor-card-cover">
        <Link to={profile} tabIndex={-1} aria-hidden="true" className="vendor-card-photo">
          {cover
            ? <img {...responsiveImage(cover, 640, "(max-width: 639px) 94vw, (max-width: 1023px) 46vw, (max-width: 1279px) 30vw, 22vw")} alt="" loading="lazy" decoding="async" width={640} height={200} />
            : <Store aria-hidden="true" />}
        </Link>
        <span className="vendor-card-logo"><VendorLogo vendor={vendor} /></span>
        <StoreSeal vendor={vendor} />
      </div>
      <div className="vendor-card-content">
        <div className="vendor-card-title">
          {/* The seal on the cover says "Verified" or "Official Store", so the name has no tick of its own. */}
          <h3><Link to={profile}>{vendor.name}</Link></h3>
          <StoreRating vendor={vendor} />
        </div>
        {vendor.location && <p className="vendor-card-line"><MapPin aria-hidden="true" />{vendor.location}</p>}
        {vendor.businessCategory && <p className="vendor-card-line vendor-card-category"><Tag aria-hidden="true" />{vendor.businessCategory}</p>}
        {vendor.description && <p className="vendor-card-description">{vendor.description}</p>}
        {(previews.length > 0 || more > 0) && (
          <ul className="vendor-card-previews" aria-label={`Products from ${vendor.name}`}>
            {previews.map(product => (
              <li key={product._id}>
                <Link to={productPath(product)} title={product.name}>
                  <img src={sizedImage(product.image, 160)} alt={product.name} width={64} height={64} loading="lazy" decoding="async" />
                </Link>
              </li>
            ))}
            {more > 0 && (
              <li>
                <Link to={profile} className="vendor-card-more" aria-label={`${count.format(more)} more ${more === 1 ? "product" : "products"} from ${vendor.name}`}>
                  <strong>+{count.format(more)}</strong> more
                </Link>
              </li>
            )}
          </ul>
        )}
        <Link to={profile} aria-label={`View store: ${vendor.name}`} className="vendor-card-action">
          View store <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
