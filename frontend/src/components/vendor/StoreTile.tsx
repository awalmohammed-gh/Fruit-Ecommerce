/**
 * StoreTile: the short store card of the vendor directory's "Featured Stores" and "Sponsored stores" rows (/vendors).
 * Module: components/vendor; styles in pages/vendors.css. Parent: pages/VendorDirectory.
 * Vendors page redesign 2 (the owner's picture, 2026-12-26): a cover photo, the round logo overlapping its lower
 * edge, the name with the verified tick (and "Official Store" for GreenFarm's own store), "category · location",
 * the rating, and a round arrow on the right. "Sponsored" marks a store whose paid Store Boost is running.
 * The whole tile opens the store: the name's link is stretched over it (its ::after), so there is one link with the
 * store's name as its text, never a link inside a link. Stateless; only public seller fields are shown.
 */
import { ArrowRight, Megaphone, Store } from "lucide-react";
import { Link } from "react-router-dom";
import type { PublicVendor } from "../../frontApisRoute/vendors";
import { responsiveImage, vendorPath } from "../../utils/links";
import { storeCover, withStoreDefaults } from "../../utils/officialStore";
import { StoreRating, StoreSeal, VendorLogo } from "../common/VendorCard";
import { VerifiedVendor } from "../common/VendorLink";

export default function StoreTile({ vendor: saved, sponsored = false }: { vendor: PublicVendor; sponsored?: boolean }) {
  const vendor = withStoreDefaults(saved);
  const cover = storeCover(vendor);
  const meta = [vendor.businessCategory, vendor.location].filter(Boolean).join(" · ");
  return (
    <article className="store-tile">
      <div className="store-tile-cover" aria-hidden="true">
        {cover
          ? <img {...responsiveImage(cover, 640, "(max-width: 1023px) 80vw, 30vw")} alt="" loading="lazy" decoding="async" width={640} height={200} />
          : <Store />}
        {sponsored && <span className="store-tile-sponsored"><Megaphone /> Sponsored</span>}
      </div>
      <div className="store-tile-body">
        <span className="store-tile-logo"><VendorLogo vendor={vendor} /></span>
        <div className="store-tile-text">
          <h3>
            <Link to={vendorPath(vendor.slug)} className="store-tile-link">{vendor.name}</Link>
            {vendor.verified && <VerifiedVendor />}
            <StoreSeal vendor={vendor} verified={false} />
          </h3>
          {meta && <p className="store-tile-meta">{meta}</p>}
          <StoreRating vendor={vendor} />
        </div>
        <span className="store-tile-go" aria-hidden="true"><ArrowRight /></span>
      </div>
    </article>
  );
}
