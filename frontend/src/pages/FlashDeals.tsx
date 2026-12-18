/**
 * The Flash Deals page (/deals): discounted products from GreenFarm and independent sellers.
 * Phase 10 step 5: the running promotion campaigns (CampaignBanners) lead the page body; hidden when there are none.
 * Feature: promotions and discovery.
 * State: category, sort and page live in the URL (useSearchParams). Data: the discounted product list and a
 * summary of offers per category (productsApi through useResource). The featured and lower sections are
 * marked once they come near the viewport (useNearViewport), so their pictures load only when needed.
 * Shows placeholder cards while loading, a retry panel on error, an empty message when nothing is on offer,
 * and page numbers. Children: DealProductCard for each offer.
 */
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Leaf, ShieldCheck, Tag, Truck } from "lucide-react";
import DealProductCard from "../components/card/DealProductCard";
import CampaignBanners from "../components/landing/CampaignBanners";
import ContentLink from "../components/common/ContentLink";
import { productsApi } from "../frontApisRoute/products";
import { useResource } from "../hooks/useResource";
import { useStoreCategories } from "../hooks/useStoreCategories";
import { useNearViewport } from "../hooks/useNearViewport";
import { mainCategorySlugs } from "../utils/categoryPhotos";
import { responsiveImage } from "../utils/links";
import "./deals.css";

// How wide the banner photo is drawn: it covers the banner, which on phones and tablets is taller than a 3:1
// photo, so there it is about three times the banner's height (measured: ~1,010px). On wider screens it is the banner's width.
const OFFERS_HERO_SIZES = "(max-width: 1023px) 65rem, (min-width: 1786px) 96rem, calc(100vw - 4rem)";

const categoryOrder = mainCategorySlugs;
const promises = [
  {Icon:Leaf,text:"Real savings on daily essentials"},
  {Icon:Truck,text:"Freshness, guaranteed"},
  {Icon:ShieldCheck,text:"Secure checkout"},
  {Icon:Truck,text:"Doorstep delivery in Accra"},
];

export default function FlashDeals() {
  const [params,setParams] = useSearchParams();
  const category = params.get("category") || "";
  const sort = ["saving","price"].includes(params.get("sort") || "") ? params.get("sort")! : "";
  const requested = Number(params.get("page"));
  const requestedPage = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  // Product pages and category totals are bounded server responses.
  const offers = useResource(`deals:${category}:${sort}:${requestedPage}`, () => productsApi.list({
    onSale: true, stock: "in", category, sort: sort === "price" ? "price_asc" : sort || "discount", page: requestedPage, limit: 8, view: "card",
  }));
  const summary = useResource("deals-summary", productsApi.offerSummary);
  const {categories,nameOf} = useStoreCategories();
  // The featured cards and the closing banner have CSS background photos; they load near the screen (data-near).
  const { ref: featuredRef, near: featuredNear } = useNearViewport();
  const { ref: moreRef, near: moreNear } = useNearViewport();
  const counts = new Map(summary.data?.categories.map(department => [department.slug, department.count]));
  const departments = categories.filter(department => counts.has(department.slug)).sort((a,b) => {
    const rank = (slug:string) => { const index=categoryOrder.indexOf(slug); return index<0 ? categoryOrder.length : index; };
    return rank(a.slug)-rank(b.slug);
  });
  const { total = 0, totalPages = 1, limit = 8 } = offers.data?.pagination ?? {};
  const page = Math.min(requestedPage, totalPages);
  const visible = offers.data?.products ?? [];
  const start = total ? (page - 1) * limit + 1 : 0;
  const end = total ? Math.min(page * limit, total) : 0;
  const { maxDiscount = 0, total: liveOffers = 0 } = summary.data ?? {};
  const firstPage = Math.max(1,Math.min(page-2,totalPages-4));
  const pages = Array.from({length:Math.min(5,totalPages)},(_,index) => firstPage+index);
  const change = (key:string,value:string) => {
    const next = new URLSearchParams(params);
    if(value) next.set(key,value); else next.delete(key);
    if(key!=="page") next.delete("page");
    setParams(next);
  };
  useEffect(() => {
    if(!offers.data || offers.loading || !params.has("page") || params.get("page")===String(page)) return;
    const next = new URLSearchParams(params);
    if(page===1) next.delete("page"); else next.set("page",String(page));
    setParams(next,{replace:true});
  },[offers.data,offers.loading,page,params,setParams]);
  const showAll = () => {
    setParams(new URLSearchParams());
    document.getElementById("offers-selection")?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  };
  const goToPage = (value:number) => {
    change("page",String(value));
    document.getElementById("offers-selection")?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  };
  return <div className="offers-page">
    <header className="offers-hero offers-container">
      <img {...responsiveImage("/content/offers-hero.jpg", 1920, OFFERS_HERO_SIZES)} className="offers-hero-photo" alt="" fetchPriority="high" decoding="sync" width="1800" height="600" />
      <div className="offers-hero-overlay" aria-hidden="true" />
      <div className="offers-hero-inner">
        <div className="offers-hero-main">
          <nav aria-label="Breadcrumb" className="offers-breadcrumb">
            <Link to="/">Home</Link>
            <ChevronRight size={13} aria-hidden="true" />
            <span aria-current="page">Deals</span>
          </nav>
          <div className="offers-hero-copy">
            <p className="offers-eyebrow"><Tag size={14} aria-hidden="true" />Weekly Value Edit</p>
            <h1>Good food. <em>Even better prices.</em></h1>
            <p className="offers-description">
              Find savings from GreenFarm and independent sellers across fresh produce, bakery favourites, and everyday pantry staples.
            </p>
            <div className="offers-hero-actions">
              <ContentLink to="#offers-selection" className="offers-primary">
                Explore offers <ArrowRight size={16} aria-hidden="true" />
              </ContentLink>
              <Link to="/products" className="offers-secondary">
                Browse full market
              </Link>
            </div>
          </div>
        </div>

        {!!maxDiscount && (
          <div className="offers-hero-stat" aria-label={`Save up to ${maxDiscount} percent on selected products`}>
            <span className="offers-stat-label">Save up to</span>
            <strong>{maxDiscount}%</strong>
            <span className="offers-stat-meta">
              {liveOffers} {liveOffers === 1 ? "live offer" : "live offers"} in stock
            </span>
          </div>
        )}
      </div>
    </header>
    <div className="offers-container offers-body">
      <CampaignBanners id="deals-campaigns" title="Running promotions" />
      <section className="offers-value-strip" aria-label="Why shop our offers">{promises.map(({Icon,text}) => <p key={text}><Icon aria-hidden="true" /><span>{text}</span></p>)}</section>
      <section ref={featuredRef} data-near={featuredNear || undefined} className="offers-featured" aria-labelledby="featured-savings-heading">
        <div className="offers-section-heading"><h2 id="featured-savings-heading">Featured savings</h2><button type="button" onClick={showAll} className="offers-view-all">View all offers <ArrowRight size={16} aria-hidden="true" /></button></div>
        <div className="offers-featured-grid">
          <article className="offers-featured-card offers-featured-fresh">
            <div>
              <span className="offers-card-tag">Produce Deals</span>
              <h3>Fresh harvest for less</h3>
              <p>Crisp fruits, leafy greens, and garden vegetables at reduced prices.</p>
              <Link to="/deals?category=vegetables-herbs" className="offers-featured-button" onClick={() => document.getElementById("offers-selection")?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"})}>Shop produce <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </article>
          <article className="offers-featured-card offers-featured-pantry">
            <div>
              <span className="offers-card-tag">Kitchen Staples</span>
              <h3>Everyday pantry value</h3>
              <p>Stock up on grains, cooking oils, bakery, and household essentials.</p>
              <Link to="/deals?category=grains-cereals-legumes" className="offers-featured-button" onClick={() => document.getElementById("offers-selection")?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"})}>Shop pantry <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </article>
        </div>
      </section>
      <section id="offers-selection" className="offers-selection" aria-labelledby="offers-heading">
        <div className="offers-selection-heading"><p className="offers-eyebrow">Small savings, everyday joy</p><h2 id="offers-heading">Find your next good deal.</h2></div>
        <div className="offers-toolbar">
          <div className="offers-tabs" role="group" aria-label="Offer categories"><button type="button" aria-pressed={!category} onClick={() => change("category","")}>All offers {summary.data && <span>({liveOffers})</span>}</button>{departments.map(department => <button key={department.slug} type="button" aria-pressed={category===department.slug} onClick={() => change("category",department.slug)}>{department.name}<span>({counts.get(department.slug)})</span></button>)}</div>
          <div className="offers-sort"><label htmlFor="offers-sort">Sort by</label><select id="offers-sort" value={sort} onChange={event => change("sort",event.target.value)}><option value="">Biggest discount</option><option value="saving">Highest GHS saving</option><option value="price">Lowest price</option></select><ChevronDown size={15} aria-hidden="true" /></div>
        </div>
        <p className="sr-only" role="status" aria-live="polite">{offers.loading ? "Loading offers" : `${total} offers${category ? ` in ${nameOf(category)}` : ""}. Showing ${start} to ${end}.`}</p>
        {offers.error ? <div className="offers-empty" role="alert"><AlertCircle size={30} aria-hidden="true" /><h3>We couldn't load the offers.</h3><p>{offers.error}</p><button type="button" onClick={offers.reload}>Try again</button></div>
        : offers.loading ? <div className="offers-grid" aria-busy="true" aria-label="Loading offers">{Array.from({length:8},(_,index) => <div key={index} className="offer-skeleton" />)}</div>
        : visible.length ? <div className="offers-grid">{visible.map(product => <DealProductCard key={product._id} product={product} />)}</div>
        : <div className="offers-empty"><Tag size={30} aria-hidden="true" /><h3>No offers here just yet.</h3><p>{category ? "Try another department to find more savings." : "Fresh offers will appear here as soon as they are available."}</p>{category ? <button onClick={() => change("category","")}>See all offers</button> : <Link to="/products">Explore the market</Link>}</div>}
        {!!total && !offers.loading && !offers.error && <div className="offers-pagination-row"><p>Showing {start}-{end} of {total} offers</p>{totalPages>1 && <nav className="offers-pagination" aria-label="Offer pages"><button aria-label="Previous offers page" disabled={page<=1} onClick={() => goToPage(page-1)}><ArrowLeft size={19} /></button>{pages.map(value => <button key={value} aria-label={`Offers page ${value}`} aria-current={value===page ? "page" : undefined} onClick={() => goToPage(value)}>{value}</button>)}<button aria-label="Next offers page" disabled={page>=totalPages} onClick={() => goToPage(page+1)}><ArrowRight size={19} /></button></nav>}</div>}
      </section>
      <section ref={moreRef} data-near={moreNear || undefined} className="offers-more" aria-labelledby="offers-more-heading">
        <div>
          <span className="offers-card-tag">Basket Savings</span>
          <h2 id="offers-more-heading">More value in <span>every basket.</span></h2>
          <p>Stock up on weekly deals and enjoy reliable doorstep delivery anywhere in Accra.</p>
          <button type="button" onClick={showAll} className="offers-featured-button">Shop all deals <ArrowRight size={16} aria-hidden="true" /></button>
        </div>
      </section>
    </div>
  </div>;
}
