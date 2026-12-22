/**
 * StoreCover: the vendor profile header of a seller's shop page (Phase 15, taken out of pages/VendorStore.tsx).
 * Module: components/vendor; styles in pages/vendor-store.css, which the shop page loads.
 *
 * The seller's cover picture (GreenFarm's market picture when there is none, or when the seller's picture fails to
 * load), a breadcrumb back to Marketplace vendors, the logo, name with the verified badge, description, location,
 * business category, the number of products, the seller score and followers, and the Follow button with its
 * notifications question (hooks/useFollow.ts, FollowButton.tsx; the follower figure changes as soon as the shopper
 * follows or unfollows).
 * Props: vendor (the public profile from GET /api/vendors/:slug/profile), productCount (undefined until known).
 * GreenFarm's own store gets its default description, category and location where its record leaves them empty
 * (withStoreDefaults, utils/officialStore.ts), matching its directory card.
 * Only public profile fields are shown; the server decides which sellers are visible.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Award, MapPin, Package, Store, Users } from "lucide-react";
import { VendorLogo } from "../common/VendorCard";
import { VerifiedVendor } from "../common/VendorLink";
import type { PublicVendor } from "../../frontApisRoute/vendors";
import { responsiveImage } from "../../utils/links";
import { withStoreDefaults } from "../../utils/officialStore";
import { count } from "./storeLinks";
import { FollowButton, FollowPrompt } from "./FollowButton";
import { useFollow } from "../../hooks/useFollow";
import { followersText } from "../../utils/sellerStanding";

/** Used when the seller has no cover picture, or theirs can't be loaded. */
const DEFAULT_SHOP_COVER = "/content/market-hero.jpg";

/** The shop's header; see the file comment. */
export default function StoreCover({ vendor: saved, productCount }: { vendor: PublicVendor; productCount?: number }) {
  const vendor = withStoreDefaults(saved);
  const [failedCover, setFailedCover] = useState("");
  const customCover = vendor.coverImage?.trim();
  const cover = customCover && customCover !== failedCover ? customCover : DEFAULT_SHOP_COVER;
  const standing = vendor.standing;
  const follow = useFollow(vendor.slug, vendor.name, standing?.followers ?? 0);

  return (
    <header className="vendor-store-hero">
      <img key={cover} className="vendor-store-cover" {...responsiveImage(cover, 1920, "(max-width: 767px) 850px, 100vw")}
        alt="" fetchPriority="high" width={1920} height={640}
        onError={cover === DEFAULT_SHOP_COVER ? undefined : () => setFailedCover(cover)} />
      <div className="vendor-store-container vendor-store-hero-inner">
        <nav className="vendor-store-breadcrumb" aria-label="Breadcrumb">
          <Link to="/vendors">Marketplace vendors</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{vendor.name}</span>
        </nav>
        <div className="vendor-store-identity">
          <div className="vendor-store-logo"><VendorLogo vendor={vendor} size="lg" /></div>
          <div className="vendor-store-hero-copy">
            <h1>{vendor.name}{vendor.verified && <VerifiedVendor />}</h1>
            {vendor.description && <p className="vendor-store-hero-description">{vendor.description}</p>}
            <ul className="vendor-store-meta">
              {vendor.location && <li><MapPin aria-hidden="true" />{vendor.location}</li>}
              {vendor.businessCategory && <li><Store aria-hidden="true" />{vendor.businessCategory}</li>}
              {productCount !== undefined && <li><Package aria-hidden="true" />{count.format(productCount)} {productCount === 1 ? "product" : "products"}</li>}
              {standing && <li><Award aria-hidden="true" />{standing.sellerScore != null ? `${standing.sellerScore}% seller score` : "New seller"}</li>}
              <li><Users aria-hidden="true" />{followersText(follow.followers)}</li>
            </ul>
            <div className="vendor-store-follow">
              <FollowButton follow={follow} name={vendor.name} className="vendor-store-follow-button" />
              <FollowPrompt follow={follow} name={vendor.name} />
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
