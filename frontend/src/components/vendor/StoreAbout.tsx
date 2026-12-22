/**
 * StoreAbout: the About tab of a seller's shop page (Phase 15, taken out of pages/VendorStore.tsx).
 * Module: components/vendor; styles in pages/vendor-store.css.
 *
 * The description, location and business category; for GreenFarm's own store a note that GreenFarm sells and
 * delivers, otherwise "Verified by GreenFarm" and the month the seller joined. Props: vendor (public profile).
 * GreenFarm's own store gets its default description, category and location where its record leaves them empty
 * (withStoreDefaults, utils/officialStore.ts).
 * Below, "How this store is doing": its scores (SellerScores.tsx), when the profile has them.
 */
import { BadgeCheck, CalendarDays, MapPin, Store } from "lucide-react";
import type { PublicVendor } from "../../frontApisRoute/vendors";
import { withStoreDefaults } from "../../utils/officialStore";
import SellerScores from "./SellerScores";

/** The About tab; see the file comment. */
export default function StoreAbout({ vendor: saved }: { vendor: PublicVendor }) {
  const vendor = withStoreDefaults(saved);
  const since = vendor.joinedAt ? new Date(vendor.joinedAt) : null;
  return (
    <section className="vendor-store-info" aria-labelledby="vendor-about-heading">
      <h2 id="vendor-about-heading">About {vendor.name}</h2>
      {vendor.description && <p className="vendor-store-about-description">{vendor.description}</p>}
      <ul className="vendor-store-details">
        {vendor.location && <li><MapPin aria-hidden="true" />{vendor.location}</li>}
        {vendor.businessCategory && <li><Store aria-hidden="true" />{vendor.businessCategory}</li>}
        {vendor.official ? <li><Store aria-hidden="true" />GreenFarm’s own store. Products are sold and delivered by GreenFarm.</li>
          : <>{vendor.verified && <li><BadgeCheck aria-hidden="true" />Verified by GreenFarm</li>}
            {since && !Number.isNaN(since.getTime()) && (
              <li><CalendarDays aria-hidden="true" />Selling on GreenFarm since {since.toLocaleDateString("en-GH", { month: "long", year: "numeric" })}</li>
            )}</>}
      </ul>
      {vendor.standing && (
        <div className="vendor-store-scores">
          <h3>How this store is doing</h3>
          <SellerScores standing={vendor.standing} />
        </div>
      )}
    </section>
  );
}
