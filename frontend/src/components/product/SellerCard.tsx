/**
 * The product page's "Sold by" card. Feature: storefront (product page redesign). Used by pages/ProductPage.tsx.
 * Props: seller (the public seller summary every product carries) and children (shown under the card, such as the
 * "Report this listing" link).
 * Loads the seller's public profile (GET /api/vendors/:slug/profile, cached under the same key as the seller's store
 * page) for the logo, location and three real figures: the average rating of the seller's products ("New" before any
 * review), how many products it lists, and how many categories they cover. Until it arrives the card shows the name
 * with placeholders; if it fails the figures are left out and the name and store link still work.
 * GreenFarm's own store has no saved location, so it shows the store address from Admin → Settings.
 * Security: display only. The profile endpoint returns allowlisted public fields and hides unavailable sellers.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BadgeCheck, LayoutGrid, MapPin, ShoppingBasket, Star, Store } from "lucide-react";
import { publicVendorsApi } from "../../frontApisRoute/vendors";
import { useResource } from "../../hooks/useResource";
import { useSiteContent } from "../../hooks/useSiteContent";
import { sizedImage, vendorPath } from "../../utils/links";
import StoreIcon from "../brand/StoreIcon";

const count = new Intl.NumberFormat("en-GH");

/** "Sold by": the seller's logo, name, location, a link to its store and its catalogue figures. */
export default function SellerCard({ seller, children }: { seller: { name: string; slug: string; verified?: boolean }; children?: ReactNode }) {
  const profile = useResource(`public-vendor:${seller.slug}`, () => publicVendorsApi.profile(seller.slug));
  const store = useSiteContent().data?.store;
  const vendor = profile.data?.vendor;
  const stats = vendor?.catalogueStats;
  const location = vendor?.location || (vendor?.official ? store?.address || "Accra, Ghana" : "");
  const trusted = vendor ? vendor.verified || vendor.official : seller.verified;
  const figures = profile.data && [
    { icon: Star, value: stats?.reviewCount ? stats.rating.toFixed(1) : "New", label: "Seller rating", tone: "star" },
    { icon: ShoppingBasket, value: count.format(stats?.productCount ?? profile.data.productCount ?? 0), label: "Products" },
    { icon: LayoutGrid, value: count.format(profile.data.categories.length), label: profile.data.categories.length === 1 ? "Category" : "Categories" },
  ];

  return (
    <div className="pd-seller-wrap">
      <section className="pd-seller" aria-labelledby="pd-seller-heading">
        <h2 id="pd-seller-heading" className="pd-seller-label">Sold by</h2>
        <div className="pd-seller-identity">
          <span className="pd-seller-logo">
            {vendor?.logo ? <img src={sizedImage(vendor.logo, 160)} alt="" width={60} height={60} loading="lazy" />
              : vendor?.official ? <StoreIcon size={34} /> : <Store aria-hidden="true" />}
          </span>
          <div className="min-w-0">
            <p className="pd-seller-name">
              <span>{vendor?.name ?? seller.name}</span>
              {trusted && <BadgeCheck aria-label={vendor?.official ? "Official GreenFarm store" : "Verified vendor"} />}
            </p>
            {location && <p className="pd-seller-place"><MapPin aria-hidden="true" />{location}</p>}
          </div>
        </div>
        <Link to={vendorPath(seller.slug)} className="pd-seller-visit">Visit vendor store <ArrowRight aria-hidden="true" /></Link>
        {profile.loading && !profile.data ? <div className="pd-seller-stats is-loading" aria-hidden="true"><span /><span /><span /></div>
          : figures && <dl className="pd-seller-stats">
            {figures.map(({ icon: Icon, value, label, tone }) => (
              <div key={label}>
                <Icon aria-hidden="true" data-tone={tone} />
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>}
      </section>
      {children}
    </div>
  );
}
