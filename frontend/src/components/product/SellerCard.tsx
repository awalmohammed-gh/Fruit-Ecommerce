/**
 * The product page's "Sold by" card. Feature: storefront (product page redesign). Used by pages/ProductPage.tsx.
 * Props: seller (the public seller summary every product carries) and children (shown under the card, such as the
 * "Report this listing" link).
 * Loads the seller's public profile (GET /api/vendors/:slug/profile, cached under the same key as the seller's store
 * page) for the logo, location and three figures: the seller score ("New" for a new seller), followers and how many
 * products it lists; then "Seller performance", its scores in words (components/vendor/SellerPerformance.tsx). Until it arrives the card shows the name
 * with placeholders; if it fails the figures are left out and the name, Follow and store link still work.
 * Following: the Follow button and its notifications question (hooks/useFollow.ts, components/vendor/FollowButton.tsx);
 * the follower figure changes as soon as the shopper follows or unfollows.
 * GreenFarm's own store has no saved location, so it shows the store address from Admin → Settings.
 * Security: display only. The profile endpoint returns allowlisted public fields and hides unavailable sellers.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Award, BadgeCheck, MapPin, ShoppingBasket, Store, Users } from "lucide-react";
import { publicVendorsApi } from "../../frontApisRoute/vendors";
import { useResource } from "../../hooks/useResource";
import { useStoreContact } from "../../hooks/useSiteContent";
import { sizedImage, vendorPath } from "../../utils/links";
import StoreIcon from "../brand/StoreIcon";
import { FollowButton, FollowPrompt } from "../vendor/FollowButton";
import SellerPerformance from "../vendor/SellerPerformance";
import { useFollow } from "../../hooks/useFollow";
import { followerNumber } from "../../utils/sellerStanding";

const count = new Intl.NumberFormat("en-GH");

/** "Sold by": the seller's logo, name, location, a link to its store and its catalogue figures. */
export default function SellerCard({ seller, children }: { seller: { name: string; slug: string; verified?: boolean }; children?: ReactNode }) {
  const profile = useResource(`public-vendor:${seller.slug}`, () => publicVendorsApi.profile(seller.slug));
  const storeAddress = useStoreContact().address;
  const vendor = profile.data?.vendor;
  const stats = vendor?.catalogueStats;
  const location = vendor?.location || (vendor?.official ? storeAddress : "");
  const trusted = vendor ? vendor.verified || vendor.official : seller.verified;
  const standing = vendor?.standing;
  const name = vendor?.name ?? seller.name;
  const follow = useFollow(seller.slug, name, standing?.followers ?? 0);
  const figures = profile.data && [
    { icon: Award, value: standing?.sellerScore != null ? `${standing.sellerScore}%` : "New", label: "Seller score", tone: "star" },
    { icon: Users, value: followerNumber(follow.followers), label: follow.followers === 1 ? "Follower" : "Followers" },
    { icon: ShoppingBasket, value: count.format(stats?.productCount ?? profile.data.productCount ?? 0), label: "Products" },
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
              <span>{name}</span>
              {trusted && <BadgeCheck aria-label={vendor?.official ? "Official GreenFarm store" : "Verified vendor"} />}
            </p>
            {location && <p className="pd-seller-place"><MapPin aria-hidden="true" />{location}</p>}
          </div>
        </div>
        <div className="pd-seller-actions">
          <FollowButton follow={follow} name={name} />
          <Link to={vendorPath(seller.slug)} className="pd-seller-visit">Visit store <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div className="pd-seller-prompt"><FollowPrompt follow={follow} name={name} /></div>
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
        {standing && <div className="pd-seller-scores"><SellerPerformance standing={standing} /></div>}
      </section>
      {children}
    </div>
  );
}
