/**
 * Seller card for the vendor directory (/vendors). Feature: marketplace vendor discovery. Reusable wherever a list
 * of PublicVendor records is the page's main content (its heading is an h2).
 * Props: vendor (public seller data from GET /api/vendors?view=directory, with catalogueStats and up to three
 * product previews). Stateless: no hooks or API calls; the parent (pages/VendorDirectory) loads the vendors and
 * handles loading, error and empty states.
 * Vendors page redesign (reference layout): a short cover strip; the logo overlapping it; the name with the verified
 * badge and, on the right, the rating with its review count; "category · location"; a two-line description; then a
 * bottom row of up to three product photos, a "+N more" tile (the seller's other public listings) and "View store".
 * GreenFarm's own store falls back to the market photo and keeps its "Official store" tag. Its record has no
 * description, category or location saved, so it also falls back to OFFICIAL_STORE's text (only for the fields it
 * lacks); independent sellers always show exactly what they saved.
 * The card is an <article>, not one large link, because it holds several links (the shop and each previewed
 * product) and links can't be nested. Only public fields are rendered; the server never sends anything else.
 * Also exports VendorLogo, used by the shop header (components/vendor/StoreCover).
 */
import { ArrowRight, MapPin, Star, Store } from "lucide-react";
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
/** What GreenFarm's own store card says when its record leaves these empty (the footer gives the same city). */
const OFFICIAL_STORE = {
  description: "GreenFarm's own store: fresh produce, pantry staples and everyday groceries, delivered across Accra.",
  businessCategory: "Groceries",
  location: "Accra, Ghana",
};

export default function VendorCard({ vendor }: { vendor: PublicVendor }) {
  const profile = vendorPath(vendor.slug);
  const stats = vendor.catalogueStats;
  const cover = vendor.coverImage || (vendor.official ? "/content/market-hero.jpg" : "");
  const previews = vendor.products ?? [];
  // Listings beyond the previews; the tile links to the shop, where all of them are.
  const more = stats ? Math.max(0, stats.productCount - previews.length) : 0;
  const fallback = vendor.official ? OFFICIAL_STORE : undefined;
  const description = vendor.description || fallback?.description;
  const meta = [vendor.businessCategory || fallback?.businessCategory, vendor.location || fallback?.location].filter(Boolean);
  return (
    <article className="vendor-card">
      <Link to={profile} className="vendor-card-cover" tabIndex={-1} aria-hidden="true">
        {cover
          ? <img {...responsiveImage(cover, 640, "(max-width: 639px) 94vw, (max-width: 1023px) 46vw, 30vw")} alt="" loading="lazy" decoding="async" width={640} height={96} />
          : <Store aria-hidden="true" />}
        {vendor.official && <span className="vendor-card-featured"><Star aria-hidden="true" /> Official store</span>}
      </Link>
      <div className="vendor-card-content">
        <div className="vendor-card-identity">
          <div className="vendor-card-logo"><VendorLogo vendor={vendor} /></div>
          <div className="vendor-card-details">
            <div className="vendor-card-title">
              <h2><Link to={profile}>{vendor.name}</Link>{vendor.verified && <VerifiedVendor />}</h2>
              {stats && stats.reviewCount > 0
                ? (
                  <p className="vendor-card-rating">
                    <Star aria-hidden="true" /><strong>{stats.rating.toFixed(1)}</strong>
                    <span aria-hidden="true">({count.format(stats.reviewCount)})</span>
                    <span className="sr-only">out of 5 from {count.format(stats.reviewCount)} product {stats.reviewCount === 1 ? "review" : "reviews"}</span>
                  </p>
                )
                : stats && <p className="vendor-card-rating vendor-card-unrated">No reviews yet</p>}
            </div>
            {meta.length > 0 && (
              <p className="vendor-card-meta">
                <MapPin aria-hidden="true" />
                {/* Each part is its own span so a long category or location wraps without splitting the other. */}
                {meta.map((part, index) => <span key={part}>{index > 0 && <span aria-hidden="true" className="vendor-card-dot">·</span>}{part}</span>)}
              </p>
            )}
          </div>
        </div>
        {description && <p className="vendor-card-description">{description}</p>}
        <div className="vendor-card-footer">
          {(previews.length > 0 || more > 0) && (
            <ul className="vendor-card-previews" aria-label={`Products from ${vendor.name}`}>
              {previews.map(product => (
                <li key={product._id}>
                  <Link to={productPath(product)} title={product.name}>
                    <img src={sizedImage(product.image, 160)} alt={product.name} width={56} height={56} loading="lazy" decoding="async" />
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
      </div>
    </article>
  );
}
