/**
 * "Vendors on GreenFarm" on the home page: four seller cards (GreenFarm's own store included) with their photo,
 * rating, location, product count and a link to each shop. Feature: storefront landing page. Not reusable.
 * Props: none. Hooks: useNearViewport (loads only when the section is near the screen) and useResource
 * (GET /api/vendors?view=home, which returns at most four sellers with their catalogue totals).
 * States: "Loading vendors…", a retry message on error, and a "no vendors yet" message with a link to the shop.
 * Only public seller fields are shown; the server sends nothing else.
 */
import { ArrowRight, MapPin, Package, ShieldCheck, Star, Store } from "lucide-react";
import { Link } from "react-router-dom";
import { publicVendorsApi } from "../../frontApisRoute/vendors";
import { useNearViewport } from "../../hooks/useNearViewport";
import { useResource } from "../../hooks/useResource";
import { sizedImage, vendorPath } from "../../utils/links";
import { VerifiedVendor } from "../common/VendorLink";

const count = new Intl.NumberFormat("en-GH");

export default function VendorDiscovery() {
  const { ref, near } = useNearViewport(true, { margin: "480px" });
  const { data, error, reload } = useResource(near ? "home-vendors" : null,
    () => publicVendorsApi.list({ limit: 4, view: "home" }));

  return (
    <section ref={ref} aria-labelledby="home-sellers-heading" className="home-vendors">
      <div className="home-section-heading">
        <div className="home-vendor-heading">
          <ShieldCheck aria-hidden="true" />
          <div>
            <h2 id="home-sellers-heading">Vendors on GreenFarm</h2>
            <p className="home-section-detail">Discover the local businesses behind the products.</p>
          </div>
        </div>
        <Link to="/vendors" className="home-section-link">View all vendors <ArrowRight aria-hidden="true" /></Link>
      </div>
      {error ? (
        <p className="home-catalog-status" role="alert">
          We couldn't load the vendors. <button type="button" onClick={reload}>Try again</button>
        </p>
      ) : data?.vendors.length ? (
        <ul className="home-vendor-grid">
          {data.vendors.map((vendor) => {
            const profile = vendorPath(vendor.slug);
            const photo = vendor.coverImage || vendor.logo;
            const location = [vendor.location, vendor.businessCategory].filter(Boolean).join(" · ");
            const stats = vendor.catalogueStats;
            return (
              <li key={vendor.slug}>
                <article className="home-vendor-card">
                  <Link to={profile} className="home-vendor-photo" aria-label={`Visit ${vendor.name}`}>
                    {photo
                      ? <img src={sizedImage(photo, 320)} alt="" loading="lazy" decoding="async" width={160} height={160} />
                      : <Store aria-hidden="true" />}
                  </Link>
                  <div className="home-vendor-info">
                    <h3><Link to={profile}>{vendor.name}</Link>{vendor.verified && <VerifiedVendor />}</h3>
                    {stats && stats.reviewCount > 0 && (
                      <p className="home-vendor-rating">
                        <Star aria-hidden="true" /><strong>{stats.rating.toFixed(1)}</strong>
                        <span>({count.format(stats.reviewCount)} product {stats.reviewCount === 1 ? "review" : "reviews"})</span>
                      </p>
                    )}
                    {location && <p><MapPin aria-hidden="true" />{location}</p>}
                    {stats && <p><Package aria-hidden="true" />{count.format(stats.productCount)} {stats.productCount === 1 ? "product" : "products"}</p>}
                    <Link to={profile} className="home-vendor-shop" aria-label={`View shop for ${vendor.name}`}>
                      View shop <ArrowRight aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      ) : data ? (
        <p className="home-catalog-status">No vendors are listed yet. <Link to="/products">Browse all products</Link></p>
      ) : (
        <p className="home-catalog-status" role="status">Loading vendors…</p>
      )}
    </section>
  );
}
