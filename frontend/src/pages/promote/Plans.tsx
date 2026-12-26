/**
 * Plans (/promote, 2026-12-26): every advertising plan on one page. Module: promote. Public, outside the store's layout,
 * with a small header of its own.
 *
 * Three tabs: Product Boost and Store Boost for sellers, Brand Advertising for any business (?for=product|store|brand,
 * so each has an address of its own). It joins the two ways of advertising, which stay as they are:
 * - brands see how they would look on /promote-your-brand, choose here, and go on to the form there;
 * - sellers choose here, and pay on their own Boosts page (pages/seller/SellerBoosts.tsx).
 * Names, days, prices and places are the Super Admin's (Admin → Boosts and Admin → Brand Advertising); nothing is typed
 * in here, and nothing is bought here. Rules: planRules.ts.
 * Every "advertise" button in the store opens it, and the "boost" buttons on a seller's Home page (with ?store=, so their
 * store is already chosen).
 * State: the store a seller with several chose. API: boostsApi.plans, brandsApi.options, and sellerApi.mine when signed in.
 */
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRightIcon, MegaphoneIcon, StoreIcon as ShopIcon, TagIcon } from "lucide-react";
import StoreIcon from "../../components/brand/StoreIcon";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { boostsApi } from "../../frontApisRoute/boosts";
import { BRAND_PLACES, brandsApi } from "../../frontApisRoute/brands";
import { sellerApi } from "../../frontApisRoute/vendors";
import { useResource } from "../../hooks/useResource";
import { PLACES } from "../../utils/boostPlaces";
import PlaceDrawing from "./PlaceDrawing";
import PlanCard from "./PlanCard";
import { boostPlans, brandPlans, kindOf, openStores, planLink, storeFor, type Kind, type Place, type Plan } from "./planRules";
import styles from "./Plans.module.css";

const ALL_PLACES: Record<Kind, Place[]> = {
  product: PLACES.product.map(({ place, name, where }) => ({ id: place, name, text: `${where}.` })),
  store: PLACES.store.map(({ place, name, where }) => ({ id: place, name, text: `${where}.` })),
  brand: BRAND_PLACES.map(({ value, label, hint }) => ({ id: value, name: label, text: hint })),
};
interface Tab { kind: Kind; icon: typeof TagIcon; name: string; about: ReactNode; steps: [title: string, text: string][] }
const BOOST_STEPS = (what: string, shown: string): Tab["steps"] => [
  ["Choose a plan", what],
  ["Pay", "With mobile money, or from earnings GreenFarm holds for you."],
  ["It starts at once", shown],
  ["It ends by itself", "After the days you paid for. Nothing is charged again."],
];
const TABS: Tab[] = [
  { kind: "product", icon: TagIcon, name: "Product Boost", about: "For sellers. One of your products is shown to more shoppers, marked Sponsored.",
    steps: BOOST_STEPS("Then pick which of your products to show.", "Shoppers see its photo, price and Add to Cart.") },
  { kind: "store", icon: ShopIcon, name: "Store Boost", about: "For sellers. Your whole store is shown to more shoppers, with its logo and products.",
    steps: BOOST_STEPS("It covers your store and its products in stock.", "Shoppers see your logo and can open your store.") },
  { kind: "brand", icon: MegaphoneIcon, name: "Brand Advertising",
    about: <>For any business. Your picture or GIF is shown to shoppers, and you don't need to sell here. <Link to="/promote-your-brand">See your brand on GreenFarm</Link></>,
    steps: [
      ["Choose a plan", "Then send your picture and the day it starts. We can design one for you."],
      ["We check it", "We email you a private link to pay. You have 3 days."],
      ["It shows on your day", "Marked Advertisement, with your brand's name."],
      ["It ends by itself", "After your last day. Nothing is renewed or charged by itself."],
    ] },
];

/** What a seller needs to know before choosing: that a store is needed, or which of their stores it is for. */
function ForSellers({ signedIn, businesses, slug, from, onPick }: { signedIn: boolean; businesses: { slug: string; name: string; status: string }[] | undefined; slug: string; from: string; onPick: (slug: string) => void }) {
  if (!signedIn) return <p className={styles.note}>You need a store on GreenFarm. <Link to="/sell/sign-in" state={{ from }}>Sign in to yours</Link> or <Link to="/sell">open a store</Link>.</p>;
  if (!businesses) return null;
  const stores = openStores(businesses);
  if (!stores.length) return businesses.length
    ? <p className={styles.note}>Your store isn't open yet. <Link to="/sell/status">See your application</Link></p>
    : <p className={styles.note}>You need a store on GreenFarm first. <Link to="/sell">Open a store</Link></p>;
  if (stores.length === 1) return null;
  return (
    <div className={styles.stores} role="group" aria-label="Which store is it for?">
      <span>Which store is it for?</span>
      {stores.map((store) => <button key={store.slug} type="button" aria-pressed={store.slug === slug} onClick={() => onPick(store.slug)}>{store.name}</button>)}
    </div>
  );
}

export default function Plans() {
  const [query, setQuery] = useSearchParams();
  const kind = kindOf(query.get("for")), brand = kind === "brand";
  const { user } = useCustomerAuth();
  const [slug, setSlug] = useState(query.get("store") ?? "");
  const boosts = useResource(brand ? null : "boost-plans", boostsApi.plans);
  const brands = useResource(brand ? "brand-options" : null, brandsApi.options);
  const mine = useResource(user && !brand ? `plans-stores:${user._id}` : null, sellerApi.mine, user?._id ?? null);

  const { about, steps, name } = TABS.find((tab) => tab.kind === kind)!, places = ALL_PLACES[kind];
  const { error, reload } = brand ? brands : boosts;
  let plans: Plan[] | null = null;
  if (kind === "brand") plans = brands.data && brandPlans(brands.data.packages, places);
  else plans = boosts.data && boostPlans(kind, boosts.data[kind], places);
  const businesses = mine.data?.vendors, visitor = { signedIn: !!user, businesses, slug }, planStore = storeFor(businesses, slug);
  const here = `/promote?for=${kind}`;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link to="/" className={styles.logo} aria-label="GreenFarm home"><StoreIcon size={34} /><span>Green<strong>Farm</strong></span></Link>
        <a href="#how" className={styles.how}>How it works</a>
      </header>

      <main>
        <div className={styles.intro}>
          <h1>Choose your advertising plan</h1>
          <p>Be seen by people while they shop for food. One price for all the days, with nothing to cancel.</p>
        </div>

        <div className={styles.tabs} role="group" aria-label="What do you want to advertise?">
          {TABS.map(({ kind: value, icon: Icon, name: label }) => (
            <button key={value} type="button" aria-pressed={value === kind} onClick={() => setQuery({ for: value }, { replace: true })}><Icon aria-hidden="true" />{label}</button>
          ))}
        </div>
        <p className={styles.about}>{about}</p>
        {!brand && <ForSellers signedIn={!!user} businesses={businesses} slug={planStore?.slug ?? ""} from={here} onPick={setSlug} />}

        <section aria-label={`${name} plans`} aria-busy={!plans && !error}>
          {plans?.length ? <ul className={styles.cards} data-count={plans.length}>
            {plans.map((plan) => <PlanCard key={plan.id} kind={kind} plan={plan} places={places} to={planLink(kind, plan.id, visitor)} from={user || brand ? undefined : here} />)}
          </ul>
            : plans ? <p className={styles.empty}><strong>No {name} plans are on sale right now.</strong> Please look again soon.</p>
              : error ? <p className={styles.empty} role="alert"><strong>We couldn't load the plans.</strong> {error} <button type="button" onClick={reload}>Try again</button></p>
                : <div className={styles.loading} role="status" aria-label="Loading the plans" />}
          {brand && !!plans?.length && <p className={styles.unsure}>Not sure which one? <Link to="/promote-your-brand/start?package=unsure">Let us choose for you<ArrowRightIcon aria-hidden="true" /></Link></p>}
        </section>

        <section className={styles.where} aria-labelledby="where-title">
          <h2 id="where-title">Where shoppers see it</h2>
          <p>{brand ? "Your picture is the green part." : kind === "store" ? "Your store is the green part." : "Your product is the green part."} Under each place are the plans that include it.</p>
          <ul>
            {places.map(({ id, name: place }) => {
              const having = plans?.filter((plan) => plan.places.includes(id)).map((plan) => plan.name) ?? [];
              return <li key={id}><PlaceDrawing kind={kind} place={id} /><h3>{place}</h3>{!!plans?.length && <p>{having.length ? having.join(", ") : "In no plan right now"}</p>}</li>;
            })}
          </ul>
        </section>

        <section className={styles.steps} id="how" aria-labelledby="how-title">
          <h2 id="how-title">How it works</h2>
          <ol>{steps.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}</ol>
        </section>
      </main>
    </div>
  );
}
