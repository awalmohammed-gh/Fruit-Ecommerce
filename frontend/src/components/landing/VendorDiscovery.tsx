/**
 * "Vendors on GreenFarm" on the home page: four seller cards (GreenFarm's own store included) with their photo,
 * rating, location, product count and a link to each shop. Feature: storefront landing page. Not reusable.
 * Props: none. Hooks: useNearViewport (loads only when the section is near the screen) and useResource
 * (GET /api/vendors?view=home, which returns at most four sellers with their catalogue totals).
 * Phase 10 step 4: the featured sellers (GET /api/content/featured/sellers, loaded alongside) come first, in the
 * admin's order and marked "Featured"; the newest sellers fill any places left. If only the featured list fails to
 * load, the section still shows the usual sellers.
 * States: "Loading vendors…", a retry message on error, and a "no vendors yet" message with a link to the shop.
 * Only public seller fields are shown; the server sends nothing else.
 * Phones: the cards are a row the shopper swipes, one card at a time with the next one peeking in, and dots below
 * that follow the swipe (pages/home.css). Nothing moves on its own: there is no timer. Wider screens show a grid.
 */
import { useRef, useState } from "react";
import { ArrowRight, MapPin, Package, ShieldCheck, Sparkles, Star, Store } from "lucide-react";
import { Link } from "react-router-dom";
import { publicVendorsApi, type PublicVendor } from "../../frontApisRoute/vendors";
import { featuredApi } from "../../frontApisRoute/featured";
import { useNearViewport } from "../../hooks/useNearViewport";
import { useResource } from "../../hooks/useResource";
import { sizedImage, vendorPath } from "../../utils/links";
import { VerifiedVendor } from "../common/VendorLink";

const count = new Intl.NumberFormat("en-GH");
const HOME_VENDORS = 4;

/** Featured sellers first (marked), then the newest ones, without repeats, up to four. */
async function homeVendors() {
  const [featured, newest] = await Promise.all([
    featuredApi.sellers().then(result => result.vendors, () => [] as PublicVendor[]),
    publicVendorsApi.list({ limit: HOME_VENDORS, view: "home" }),
  ]);
  const picked = new Set(featured.map(vendor => vendor.slug));
  return [
    ...featured.map(vendor => ({ ...vendor, featured: true })),
    ...newest.vendors.filter(vendor => !picked.has(vendor.slug)).map(vendor => ({ ...vendor, featured: false })),
  ].slice(0, HOME_VENDORS);
}

export default function VendorDiscovery() {
  const { ref, near } = useNearViewport(true, { margin: "480px" });
  const { data: vendors, error, reload } = useResource(near ? "home-vendors" : null, homeVendors);
  const row = useRef<HTMLUListElement>(null);
  // The card the swipeable row (phones) is showing: the one whose left edge is nearest the row's.
  const [shown, setShown] = useState(0);
  const cards = () => [...(row.current?.children ?? [])] as HTMLElement[];
  const followSwipe = () => {
    const list = row.current;
    if (!list) return;
    const distances = cards().map((card) => Math.abs(card.offsetLeft - list.scrollLeft));
    setShown(distances.indexOf(Math.min(...distances)));
  };
  const showCard = (index: number) => {
    const card = cards()[index];
    if (!card || !row.current) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.current.scrollTo({ left: card.offsetLeft, behavior: smooth ? "smooth" : "auto" });
  };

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
      ) : vendors?.length ? (
        <>
        <ul ref={row} className="home-vendor-grid" onScroll={followSwipe}>
          {vendors.map((vendor) => {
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
                    {vendor.featured && <span className="home-vendor-featured"><Sparkles aria-hidden="true" /> Featured</span>}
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
        {vendors.length > 1 && (
          <div className="home-vendor-dots" role="group" aria-label="Choose a vendor">
            {vendors.map((vendor, index) => (
              <button
                key={vendor.slug}
                type="button"
                onClick={() => showCard(index)}
                aria-label={`Show ${vendor.name}`}
                aria-current={index === shown ? "true" : undefined}
              >
                <span />
              </button>
            ))}
          </div>
        )}
        </>
      ) : vendors ? (
        <p className="home-catalog-status">No vendors are listed yet. <Link to="/products">Browse all products</Link></p>
      ) : (
        <p className="home-catalog-status" role="status">Loading vendors…</p>
      )}
    </section>
  );
}
