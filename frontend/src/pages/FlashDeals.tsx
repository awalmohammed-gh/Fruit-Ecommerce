/**
 * The Deals page (/deals): discounted products from GreenFarm and independent sellers.
 * Feature: promotions and discovery. Module: storefront pages.
 *
 * Layout (redesigned to the Weekly Deals reference, Dec 2026):
 *   a green hero with the GreenFarm bag photo, a "Weekly deals" pill, two actions and a "Save up to N%" seal (the
 *   biggest live discount, from the server; hidden when there is none) → a white reassurance card → the running
 *   promotion campaigns (CampaignBanners; hidden when there are none) → two featured savings banners → "Today's best
 *   deals" with category chips (an icon each, scrollable with an arrow), a sort menu, the offer grid and page numbers →
 *   a closing "More value in every basket" banner.
 *
 * State: category, sort and page live in the URL (useSearchParams), so links can be shared and the back button works.
 * Hooks: useResource (the discounted product page and the offer summary per category, from productsApi),
 *   useStoreCategories (category names), useNearViewport (the featured and closing banners' background photos load
 *   only near the screen), and a ResizeObserver that shows the chip arrow only while the chips overflow.
 * API calls: GET /api/products (onSale, in stock, by category and sort, 8 per page) and the offer summary.
 * States: placeholder cards while loading, a retry panel on error, an empty message when nothing is on offer.
 * Children: DealProductCard for each offer. Not reusable: one page. Every price and discount shown is the server's.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertCircle, Apple, ArrowLeft, ArrowRight, Beef, Carrot, ChevronDown, ChevronRight, CookingPot, Croissant, CupSoda, Fish,
  Flame, Leaf, Milk, Package, ShieldCheck, ShoppingBasket, Sprout, Tag, Truck, Wheat, type LucideIcon,
} from "lucide-react";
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

// How wide the hero photo is drawn. On wide screens it fills the right ~62% of the banner; on phones and tablets it
// covers the whole (taller) banner, so it is drawn about three times the banner's height wide.
const OFFERS_HERO_SIZES = "(max-width: 1023px) 65rem, (min-width: 1786px) 60rem, 62vw";

const categoryOrder = mainCategorySlugs;
// One icon per main category for the chips; any other category gets the basket.
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "vegetables-herbs": Carrot, "fresh-fruits": Apple, "tubers-roots-plantain": Sprout, "grains-cereals-legumes": Wheat,
  "meat-poultry": Beef, "fish-seafood": Fish, "dairy-eggs": Milk, "cooking-ingredients": CookingPot,
  "packaged-foods-provisions": Package, beverages: CupSoda, "bakery-snacks": Croissant,
};
// Payment is cash on delivery, so the checkout promise says so rather than promising card payments.
const promises = [
  { Icon: Tag, title: "Great savings", text: "Deals every week" },
  { Icon: Leaf, title: "Farm-fresh quality", text: "Freshness, guaranteed" },
  { Icon: ShieldCheck, title: "Secure checkout", text: "Pay in cash on delivery" },
  { Icon: Truck, title: "Reliable delivery", text: "Doorstep delivery across Ghana" },
];

const scrollToOffers = () => document.getElementById("offers-selection")?.scrollIntoView({
  block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
});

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
  // The arrow after the chips appears only while they don't all fit, and scrolls them along.
  const chipsRef = useRef<HTMLDivElement>(null);
  const [chipsOverflow, setChipsOverflow] = useState(false);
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
  useEffect(() => {
    const chips = chipsRef.current;
    if (!chips) return;
    const measure = () => setChipsOverflow(chips.scrollWidth - chips.clientWidth > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(chips);
    return () => observer.disconnect();
  }, [departments.length]);
  const showAll = () => { setParams(new URLSearchParams()); scrollToOffers(); };
  const goToPage = (value:number) => { change("page",String(value)); scrollToOffers(); };
  const scrollChips = () => {
    const chips = chipsRef.current;
    if (!chips) return;
    const atEnd = chips.scrollLeft + chips.clientWidth >= chips.scrollWidth - 4;
    chips.scrollBy({ left: atEnd ? -chips.scrollWidth : chips.clientWidth * 0.7, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  return <div className="offers-page">
    <header className="offers-hero offers-container">
      <img {...responsiveImage("/content/offers-hero.jpg", 1920, OFFERS_HERO_SIZES)} className="offers-hero-photo" alt="" fetchPriority="high" decoding="sync" width="1800" height="600" />
      <div className="offers-hero-overlay" aria-hidden="true" />
      <div className="offers-hero-inner">
        <div className="offers-hero-copy">
          <p className="offers-hero-pill"><Flame size={15} aria-hidden="true" />Weekly deals</p>
          <h1>Bigger savings <span>on <em>fresh groceries.</em></span></h1>
          <p className="offers-description">Top deals on produce, pantry staples and everyday essentials from GreenFarm and trusted vendors.</p>
          <div className="offers-hero-actions">
            <ContentLink to="#offers-selection" className="offers-primary">Shop deals now <ArrowRight size={16} aria-hidden="true" /></ContentLink>
            <button type="button" onClick={showAll} className="offers-secondary">Explore all offers</button>
          </div>
        </div>
        {!!maxDiscount && (
          <div className="offers-hero-seal" role="img" aria-label={`Save up to ${maxDiscount} percent this week, on ${liveOffers} ${liveOffers === 1 ? "offer" : "offers"} in stock`}>
            <span className="offers-seal-label">Save up to</span>
            <strong>{maxDiscount}%</strong>
            <span className="offers-seal-meta">This week</span>
          </div>
        )}
      </div>
    </header>
    <div className="offers-container offers-body">
      <section className="offers-value-strip" aria-label="Why shop our deals">
        {promises.map(({Icon,title,text}) => <div key={title}><Icon aria-hidden="true" /><p><strong>{title}</strong><span>{text}</span></p></div>)}
      </section>
      <CampaignBanners id="deals-campaigns" title="Running promotions" />
      <section ref={featuredRef} data-near={featuredNear || undefined} className="offers-featured" aria-labelledby="featured-savings-heading">
        <div className="offers-section-heading"><h2 id="featured-savings-heading">Featured Savings</h2><button type="button" onClick={showAll} className="offers-view-all">View all offers <ArrowRight size={16} aria-hidden="true" /></button></div>
        <div className="offers-featured-grid">
          <article className="offers-featured-card offers-featured-fresh">
            <div>
              <span className="offers-card-tag">Produce deals</span>
              <h3>Fresh harvest for less</h3>
              <p>Crisp fruits, leafy greens and garden vegetables at reduced prices.</p>
              <Link to="/deals?category=vegetables-herbs" className="offers-featured-button" onClick={scrollToOffers}>Shop Produce <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </article>
          <article className="offers-featured-card offers-featured-pantry">
            <div>
              <span className="offers-card-tag">Pantry essentials</span>
              <h3>Everyday pantry value</h3>
              <p>Stock up on grains, cooking oils, bakery and household essentials.</p>
              <Link to="/deals?category=grains-cereals-legumes" className="offers-featured-button" onClick={scrollToOffers}>Shop Pantry <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </article>
        </div>
      </section>
      <section id="offers-selection" className="offers-selection" aria-labelledby="offers-heading">
        <div className="offers-selection-heading"><p className="offers-eyebrow">Deals &amp; discounts</p><h2 id="offers-heading">Today's best deals for your home.</h2></div>
        <div className="offers-toolbar">
          <div className="offers-chips">
            <div ref={chipsRef} className="offers-tabs" role="group" aria-label="Deal categories">
              <button type="button" aria-pressed={!category} onClick={() => change("category","")}>All Deals {summary.data && <span>({liveOffers})</span>}</button>
              {departments.map(department => {
                const Icon = CATEGORY_ICONS[department.slug] ?? ShoppingBasket;
                const count = counts.get(department.slug) ?? 0;
                return <button key={department.slug} type="button" aria-pressed={category===department.slug} onClick={() => change("category",department.slug)}
                  aria-label={`${department.name}, ${count} ${count === 1 ? "deal" : "deals"}`} title={`${count} ${count === 1 ? "deal" : "deals"}`}>
                  <Icon aria-hidden="true" />{department.name}
                </button>;
              })}
            </div>
            {chipsOverflow && <button type="button" className="offers-chips-more" onClick={scrollChips} aria-label="Show more categories"><ChevronRight size={18} aria-hidden="true" /></button>}
          </div>
          <div className="offers-sort"><label htmlFor="offers-sort">Sort by:</label><select id="offers-sort" value={sort} onChange={event => change("sort",event.target.value)}><option value="">Biggest discount</option><option value="saving">Highest GH₵ saving</option><option value="price">Lowest price</option></select><ChevronDown size={15} aria-hidden="true" /></div>
        </div>
        <p className="sr-only" role="status" aria-live="polite">{offers.loading ? "Loading deals" : `${total} deals${category ? ` in ${nameOf(category)}` : ""}. Showing ${start} to ${end}.`}</p>
        {offers.error ? <div className="offers-empty" role="alert"><AlertCircle size={30} aria-hidden="true" /><h3>We couldn't load the deals.</h3><p>{offers.error}</p><button type="button" onClick={offers.reload}>Try again</button></div>
        : offers.loading ? <div className="offers-grid" aria-busy="true" aria-label="Loading deals">{Array.from({length:8},(_,index) => <div key={index} className="offer-skeleton" />)}</div>
        : visible.length ? <div className="offers-grid">{visible.map(product => <DealProductCard key={product._id} product={product} />)}</div>
        : <div className="offers-empty"><Tag size={30} aria-hidden="true" /><h3>No deals here just yet.</h3><p>{category ? "Try another category to find more savings." : "Fresh deals will appear here as soon as they are available."}</p>{category ? <button onClick={() => change("category","")}>See all deals</button> : <Link to="/products">Explore the market</Link>}</div>}
        {!!total && !offers.loading && !offers.error && <div className="offers-pagination-row"><p>Showing {start}-{end} of {total} {total === 1 ? "deal" : "deals"}</p>{totalPages>1 && <nav className="offers-pagination" aria-label="Deal pages"><button aria-label="Previous deals page" disabled={page<=1} onClick={() => goToPage(page-1)}><ArrowLeft size={19} /></button>{pages.map(value => <button key={value} aria-label={`Deals page ${value}`} aria-current={value===page ? "page" : undefined} onClick={() => goToPage(value)}>{value}</button>)}<button aria-label="Next deals page" disabled={page>=totalPages} onClick={() => goToPage(page+1)}><ArrowRight size={19} /></button></nav>}</div>}
      </section>
      <section ref={moreRef} data-near={moreNear || undefined} className="offers-more" aria-labelledby="offers-more-heading">
        <div>
          <span className="offers-card-tag">Basket savings</span>
          <h2 id="offers-more-heading">More value in <span>every basket.</span></h2>
          <p>Stock up on weekly deals and enjoy reliable doorstep delivery anywhere in Ghana.</p>
          <button type="button" onClick={showAll} className="offers-featured-button">Shop All Deals <ArrowRight size={16} aria-hidden="true" /></button>
        </div>
      </section>
    </div>
  </div>;
}
