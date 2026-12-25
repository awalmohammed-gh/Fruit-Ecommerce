/**
 * A promotion campaign's storefront page (/promotions/:slug, Phase 10 step 5). Feature: storefront promotions.
 * Shows the campaign's banner (components/promotions/CampaignBanner.tsx, with the name, headline and time left), then its listings as the shop shows them (each with
 * the price and discount its seller set), with a link back to all deals.
 * State: none of its own; the slug comes from the URL (useParams). Data: promotionsApi.page through useResource.
 * Loading: placeholder cards under a plain heading. Error: a retry panel. Not found (a draft, scheduled or ended
 * campaign, or a wrong address): the shared "not found" view pointing to the deals. Empty: a message that the
 * offers have sold out or ended, with a link to the deals.
 * Opening one of its products is counted once each (hooks/useCampaignCount.ts); only the product's own page counts, not its
 * seller's.
 * Children: CatalogProductCard (the shop's own product card). Not reusable elsewhere.
 * Security: shows only what GET /api/content/promotions/:slug returns: a running campaign and public listings.
 */
import { Link, useParams } from "react-router-dom";
import type { MouseEvent } from "react";
import { AlertCircle, ArrowLeft, Tag } from "lucide-react";
import CatalogProductCard from "../components/card/CatalogProductCard";
import CampaignBanner from "../components/promotions/CampaignBanner";
import { promotionsApi } from "../frontApisRoute/promotions";
import { useCampaignCount } from "../hooks/useCampaignCount";
import { useResource } from "../hooks/useResource";
import { productPath } from "../utils/links";
import { endsText } from "../utils/promotions";
import { NotFoundView } from "./NotFound";
import "./market.css";
import "./promotions.css";

export default function Promotion() {
  const { slug = "" } = useParams();
  const page = useResource(`promotion:${slug}`, () => promotionsApi.page(slug));
  const count = useCampaignCount(slug);

  if (page.errorStatus === 404) {
    return <NotFoundView title="This promotion isn't running" text="It may have ended, or the link may be out of date. There are more offers on the deals page." />;
  }
  const campaign = page.data?.campaign;
  const products = page.data?.products;
  const opened = (event: MouseEvent) => {
    const address = event.target instanceof Element ? event.target.closest("a")?.getAttribute("href") : null;
    const product = address ? products?.find((entry) => productPath(entry) === address) : undefined;
    if (product) count("product", product._id);
  };
  return (
    <div className="market-page promo-page">
      <div className="catalog-container">
        <nav aria-label="Breadcrumb" className="promo-breadcrumb">
          <Link to="/deals"><ArrowLeft size={16} aria-hidden="true" /> All deals</Link>
        </nav>
        <header className="promo-hero">
          <CampaignBanner page name={campaign?.name ?? "Promotion"} headline={campaign?.headline ?? ""} banner={campaign?.banner ?? ""} {...(campaign && { ends: endsText(campaign.endsAt) })} />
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
            <div className="promo-grid" onClick={opened} onAuxClick={(event) => { if (event.button === 1) opened(event); }}>
              {products.map((product) => <CatalogProductCard key={product._id} product={product} />)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
