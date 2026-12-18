/**
 * A promotion campaign's storefront page (/promotions/:slug, Phase 10 step 5). Feature: storefront promotions.
 * Shows the campaign's banner, name, headline and time left, then its listings as the shop shows them (each with
 * the price and discount its seller set), with a link back to all deals.
 * State: none of its own; the slug comes from the URL (useParams). Data: promotionsApi.page through useResource.
 * Loading: placeholder cards under a plain heading. Error: a retry panel. Not found (a draft, scheduled or ended
 * campaign, or a wrong address): the shared "not found" view pointing to the deals. Empty: a message that the
 * offers have sold out or ended, with a link to the deals.
 * Children: CatalogProductCard (the shop's own product card). Not reusable elsewhere.
 * Security: shows only what GET /api/content/promotions/:slug returns: a running campaign and public listings.
 */
import { Link, useParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, Clock, Tag } from "lucide-react";
import CatalogProductCard from "../components/card/CatalogProductCard";
import { promotionsApi } from "../frontApisRoute/promotions";
import { useResource } from "../hooks/useResource";
import { responsiveImage } from "../utils/links";
import { endsText } from "../utils/promotions";
import { NotFoundView } from "./NotFound";
import "./market.css";
import "./promotions.css";

export default function Promotion() {
  const { slug = "" } = useParams();
  const page = useResource(`promotion:${slug}`, () => promotionsApi.page(slug));

  if (page.errorStatus === 404) {
    return <NotFoundView title="This promotion isn't running" text="It may have ended, or the link may be out of date. There are more offers on the deals page." />;
  }
  const campaign = page.data?.campaign;
  const products = page.data?.products;
  return (
    <div className="market-page promo-page">
      <div className="catalog-container">
        <nav aria-label="Breadcrumb" className="promo-breadcrumb">
          <Link to="/deals"><ArrowLeft size={16} aria-hidden="true" /> All deals</Link>
        </nav>
        <header className="promo-hero" data-banner={campaign?.banner ? "yes" : "no"}>
          {campaign?.banner && <img {...responsiveImage(campaign.banner, 1600, "(max-width: 1023px) 100vw, 80rem")} className="promo-hero-photo" alt="" fetchPriority="high" />}
          <div className="promo-hero-shade" aria-hidden="true" />
          <div className="promo-hero-copy">
            <p className="promo-eyebrow"><Tag size={14} aria-hidden="true" /> GreenFarm promotion</p>
            <h1>{campaign?.name ?? "Promotion"}</h1>
            {campaign?.headline && <p className="promo-headline">{campaign.headline}</p>}
            {campaign && <p className="promo-ends"><Clock size={15} aria-hidden="true" /> {endsText(campaign.endsAt)}</p>}
          </div>
        </header>

        {page.error && !page.data ? (
          <div className="market-empty" role="alert"><AlertCircle size={30} /><h2>We couldn't load this promotion.</h2><p>{page.error}</p><button onClick={page.reload}>Try again</button></div>
        ) : !products ? (
          <div className="promo-grid" aria-busy="true" aria-label="Loading the offers">
            {Array.from({ length: 10 }, (_, index) => <div key={index} className="catalog-card-skeleton" />)}
          </div>
        ) : products.length === 0 ? (
          <div className="market-empty"><Tag size={30} /><h2>These offers have sold out.</h2><p>Every listing in this promotion has sold out or its discount has ended.</p><Link to="/deals">See today's deals</Link></div>
        ) : (
          <>
            <p className="promo-count">{products.length} offer{products.length === 1 ? "" : "s"}, at the prices their sellers set.</p>
            <div className="promo-grid">{products.map((product) => <CatalogProductCard key={product._id} product={product} />)}</div>
          </>
        )}
      </div>
    </div>
  );
}
