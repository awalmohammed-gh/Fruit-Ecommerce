/**
 * Seller Center welcome page (/sell): the landing page for businesses thinking about selling on GreenFarm.
 * Module: seller onboarding (Seller Center, Phase A). Rendered inside layout/SellerCenterLayout.tsx.
 * Sections: hero with "Start selling" and "Sign in", how the marketplace works, the benefits of selling, what an
 * applicant needs, the four steps of "How it works", "Advertise with us" (#advertise, linked from the home page's
 * services box: Product Boosts and Official Store adverts, and for businesses that don't sell here a link to the
 * request page /promote-your-brand), and a closing call to action with a link back to the store.
 * Props: none. Hooks: useCustomerAuth only, so a signed-in visitor sees "Your businesses" instead of "Sign in".
 * No API calls, so the page has no loading or error states of its own.
 * Wording is kept to what the marketplace really does today: no promises about fees, payouts or approval times.
 * Seller onboarding redesign: "What you'll need" lists the owner's ID (now required) and the registration
 * certificate for registered companies, partnerships and cooperatives.
 * Reusable: no.
 */
import { Link } from "react-router-dom";
import {
  ArrowRightIcon, BadgeCheckIcon, BarChart3Icon, ClipboardCheckIcon, LayoutDashboardIcon, MapPinIcon, PackageIcon,
  MegaphoneIcon, PhoneIcon, ShieldCheckIcon, StoreIcon, UserRoundIcon, UsersIcon, WalletIcon, type LucideIcon,
} from "lucide-react";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { responsiveImage } from "../../utils/links";

const marketplace: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: StoreIcon, title: "One marketplace", text: "Shoppers browse GreenFarm and find products from GreenFarm and from independent local sellers side by side." },
  { icon: LayoutDashboardIcon, title: "Your own workspace", text: "You manage your listings, stock and orders from a seller dashboard that only your team can see." },
  { icon: ShieldCheckIcon, title: "Reviewed for trust", text: "GreenFarm reviews every new seller and checks listings, so shoppers can buy with confidence." },
];

const benefits: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: UsersIcon, title: "Reach local shoppers", text: "Your products appear in search, categories and on your own shop page on GreenFarm." },
  { icon: PackageIcon, title: "Simple product tools", text: "Add products with photos, set prices and discounts, and keep stock up to date." },
  { icon: BarChart3Icon, title: "Orders and sales insight", text: "Follow each order from placed to delivered and see how your products are selling." },
  { icon: BadgeCheckIcon, title: "Room to grow", text: "Invite staff with their own roles, and earn a verified badge as your business builds trust." },
];

const needs: { icon: LucideIcon; text: string }[] = [
  { icon: UserRoundIcon, text: "A GreenFarm account (the one you shop with is fine)" },
  { icon: StoreIcon, text: "Your business name, type, categories and a short description" },
  { icon: PhoneIcon, text: "A business phone, WhatsApp number and email" },
  { icon: MapPinIcon, text: "Your business location in Ghana and where orders are picked up" },
  { icon: ClipboardCheckIcon, text: "The owner's ID, and a registration certificate if the business is a registered company, partnership or cooperative" },
];

// Advertising (2026-12-22): bought on the Boosts page of the seller dashboard (pages/seller/SellerBoosts.tsx).
const advertising: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: MegaphoneIcon, title: "Sponsored Products", text: "Show one of your products to more shoppers, marked Sponsored, for the days you choose. Each plan says where: the home page, its category, searches, product pages or the search box." },
  { icon: StoreIcon, title: "Your whole store", text: "Give your store its own Official Store row on the home page, a place at the top of the Vendors page, in vendor searches or in the search box. Each plan says which." },
  { icon: WalletIcon, title: "You choose how to pay", text: "Pay by mobile money, or from earnings GreenFarm holds for you. The price is fixed and shown before you pay." },
];

const steps = [
  { title: "Sign in or create your account", text: "Use your existing GreenFarm account, or create one in a minute. You never need a second account." },
  { title: "Tell us about your business", text: "Add your business details and location. You can save and come back to finish later." },
  { title: "GreenFarm reviews your application", text: "Our team checks your details. You'll get a notification when there's a decision." },
  { title: "Add products and start selling", text: "Once approved, your seller dashboard opens: add your first products and manage your orders." },
];

export default function SellerWelcome() {
  const { user } = useCustomerAuth();

  return (
    <div className="sc-welcome">
      <section className="sc-hero" aria-labelledby="sc-hero-heading">
        <div className="sc-hero-inner">
          <div className="sc-hero-copy">
            <p className="sc-eyebrow">GreenFarm Seller Center</p>
            <h1 id="sc-hero-heading">Grow your food business with <span>GreenFarm</span></h1>
            <p className="sc-lead">
              Sell your fresh produce and groceries to shoppers who already buy on GreenFarm. List your products,
              manage your stock and orders, and build your reputation, all from one seller dashboard.
            </p>
            <div className="sc-actions">
              <Link to="/sell/apply" className="sc-button sc-button-primary">Start selling <ArrowRightIcon aria-hidden="true" /></Link>
              {user
                ? <Link to="/seller" className="sc-button sc-button-light">Your businesses</Link>
                : <Link to="/sell/sign-in" className="sc-button sc-button-light">Sign in</Link>}
            </div>
            <p className="sc-hero-note">
              {user ? <>Signed in as <strong>{user.email}</strong>. You'll apply with this account.</>
                : <>Already sell on GreenFarm? Sign in with the account you use for your business.</>}
            </p>
          </div>
          <div className="sc-hero-visual">
            <img {...responsiveImage("/content/seller-market-stall.png", 1280, "(max-width: 767px) 88vw, (min-width: 1400px) 34rem, 40vw")} alt="" width={1280} height={794} decoding="async" fetchPriority="high" />
            <div className="sc-hero-card" aria-hidden="true">
              <ShieldCheckIcon />
              <div><strong>Reviewed sellers</strong><span>Every new business is checked by GreenFarm</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="sc-section" aria-labelledby="sc-how-market-heading">
        <div className="sc-section-head">
          <p className="sc-kicker">How the marketplace works</p>
          <h2 id="sc-how-market-heading">Your business, inside a marketplace shoppers already use</h2>
        </div>
        <ul className="sc-grid-3">
          {marketplace.map(({ icon: Icon, title, text }) => (
            <li key={title} className="sc-card">
              <span className="sc-card-icon"><Icon aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="sc-section sc-section-tint" aria-labelledby="sc-benefits-heading">
        <div className="sc-section-head">
          <p className="sc-kicker">Why sell on GreenFarm</p>
          <h2 id="sc-benefits-heading">Everything you need to sell online</h2>
        </div>
        <ul className="sc-grid-4">
          {benefits.map(({ icon: Icon, title, text }) => (
            <li key={title} className="sc-card sc-card-plain">
              <span className="sc-card-icon"><Icon aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="sc-section" id="how-it-works" aria-labelledby="sc-steps-heading">
        <div className="sc-split">
          <div>
            <div className="sc-section-head sc-section-head-left">
              <p className="sc-kicker">How it works</p>
              <h2 id="sc-steps-heading">From application to your first sale</h2>
            </div>
            <ol className="sc-steps">
              {steps.map((step, index) => (
                <li key={step.title}>
                  <span className="sc-step-number" aria-hidden="true">{index + 1}</span>
                  <div><h3>{step.title}</h3><p>{step.text}</p></div>
                </li>
              ))}
            </ol>
          </div>
          <aside className="sc-needs" aria-labelledby="sc-needs-heading">
            <h3 id="sc-needs-heading">What you'll need</h3>
            <ul>
              {needs.map(({ icon: Icon, text }) => <li key={text}><Icon aria-hidden="true" /> {text}</li>)}
            </ul>
            <Link to="/sell/apply" className="sc-button sc-button-primary sc-button-block">Start your application</Link>
          </aside>
        </div>
      </section>

      <section className="sc-section sc-section-tint" id="advertise" aria-labelledby="sc-advertise-heading">
        <div className="sc-section-head">
          <p className="sc-kicker">Advertise with us</p>
          <h2 id="sc-advertise-heading">Grow your brand on the GreenFarm home page</h2>
        </div>
        <ul className="sc-grid-3">
          {advertising.map(({ icon: Icon, title, text }) => (
            <li key={title} className="sc-card">
              <span className="sc-card-icon"><Icon aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
        <div className="sc-actions sc-actions-center">
          <Link to={user ? "/seller" : "/sell/apply"} className="sc-button sc-button-primary">
            {user ? "Go to your businesses" : "Start selling to advertise"} <ArrowRightIcon aria-hidden="true" />
          </Link>
          <Link to="/promote-your-brand" className="sc-button sc-button-ghost">I have a brand, but I don't sell here</Link>
        </div>
      </section>

      <section className="sc-cta" aria-labelledby="sc-cta-heading">
        <h2 id="sc-cta-heading">Ready to reach more shoppers?</h2>
        <p>Applying takes about 15 minutes. Your progress is saved at every step, so you can finish later.</p>
        <div className="sc-actions sc-actions-center">
          <Link to="/sell/apply" className="sc-button sc-button-primary">Start selling <ArrowRightIcon aria-hidden="true" /></Link>
          <Link to="/" className="sc-button sc-button-ghost">Back to the marketplace</Link>
        </div>
      </section>
    </div>
  );
}
