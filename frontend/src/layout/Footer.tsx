/**
 * Storefront footer (December 2026 design): the brand with social accounts and "Get the App", the Shop, My Account and
 * Partner With Us links, the store's contact details, and a last row with the copyright, policies and promises.
 * Module: layout; parent: AppLayout. Styles: footer.css.
 * The text under the name is the store description from Admin → Settings → Store details; the phone, email and address
 * come from useStoreContact, shared with the Help page and the product page.
 * Seller Center Phase D added "Seller Application Status" (/sell/status). Delivery partners reach their sign-in and
 * application status from the "Become a Delivery Partner" page.
 */
import type { MouseEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { SiFacebook, SiInstagram, SiTiktok, SiYoutube } from "@icons-pack/react-simple-icons";
import { Banknote, Clock, Handshake, Headset, Mail, MapPin, Phone, ShieldCheck, ShoppingCart, Smartphone, Truck, UserRound } from "lucide-react";
import { useSiteContent, useStoreContact } from "../hooks/useSiteContent";
import StoreIcon from "../components/brand/StoreIcon";
import InstallAppButton from "../components/pwa/InstallApp";
import "./footer.css";

// TO FILL IN: the store's own accounts (full https:// addresses) and policy pages. While an address is empty, the
// icon or name is shown as plain text that can't be clicked, so nobody is sent to a missing page or a stranger's account.
const socialAccounts = [
  { name: "Facebook", Icon: SiFacebook, url: "" },
  { name: "Instagram", Icon: SiInstagram, url: "" },
  { name: "TikTok", Icon: SiTiktok, url: "" },
  { name: "YouTube", Icon: SiYoutube, url: "" },
];
const policies = [
  { label: "Privacy Policy", to: "" },
  { label: "Terms & Conditions", to: "" },
  { label: "Refund Policy", to: "" },
];

const navGroups = [
  {
    title: "Shop",
    Icon: ShoppingCart,
    links: [
      { label: "All Products", to: "/products" },
      { label: "Shop by Category", to: "/#categories" },
      { label: "Marketplace Vendors", to: "/vendors" },
      { label: "Deals & Offers", to: "/deals" },
    ],
  },
  {
    title: "My Account",
    Icon: UserRound,
    links: [
      { label: "My Account", to: "/account" },
      // My Orders is both: each order there opens its tracking page.
      { label: "Track Your Order", to: "/my-orders" },
      { label: "Order History", to: "/my-orders" },
      { label: "Delivery Addresses", to: "/my-address" },
    ],
  },
  {
    title: "Partner With Us",
    Icon: Handshake,
    links: [
      { label: "Become a Seller", to: "/sell" },
      { label: "Seller Sign In", to: "/sell/sign-in" },
      { label: "Seller Application Status", to: "/sell/status" },
    ],
  },
];

const highlights = [
  { Icon: ShieldCheck, text: "Trusted Vendors" },
  { Icon: Truck, text: "Reliable Delivery" },
  { Icon: Banknote, text: "Cash on Delivery" },
];

/** A phone number as WhatsApp's links need it: digits only, with Ghana's 233 in place of a leading 0. */
const whatsappNumber = (phone: string) => phone.replace(/\D/g, "").replace(/^0(?=\d{9}$)/, "233");

export default function Footer() {
  const { data } = useSiteContent();
  const { pathname } = useLocation();
  const siteName = data?.seo?.siteName || "GreenFarm";
  const description = data?.store?.description ||
    "Discover fresh groceries, quality food products, and trusted local vendors, all in one marketplace.";
  const { phone, email, address } = useStoreContact();

  const handleCategoryClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/") return;
    const target = document.getElementById("categories");
    if (!target) return;
    event.preventDefault();
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  };

  const contacts = [
    {
      Icon: Phone,
      label: <>Call / <a href={`https://wa.me/${whatsappNumber(phone)}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${phone}`}>WhatsApp</a></>,
      value: <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a>,
    },
    { Icon: Mail, label: "Email", value: <a href={`mailto:${email}`}>{email}</a> },
    { Icon: MapPin, label: "Location", value: address },
    { Icon: Clock, label: "Delivery Hours", value: "Daily · 7:00 AM – 8:00 PM" },
  ];

  return (
    <footer className="store-footer">
      <div className="store-container">
        <div className="footer-main">
          <div className="footer-brand">
            <Link to="/" className="footer-wordmark" aria-label={`${siteName} home`}>
              <StoreIcon size={52} tile />
              <span>{siteName}</span>
            </Link>
            <p className="footer-summary">{description}</p>
            <div className="footer-reach">
              <ul className="footer-social" aria-label={`${siteName} on social media`}>
                {socialAccounts.map(({ name, Icon, url }) => (
                  <li key={name}>
                    {url
                      ? <a href={url} target="_blank" rel="noopener noreferrer" aria-label={name}><Icon size={17} title="" aria-hidden="true" /></a>
                      : <span><Icon size={17} title={`${name} (coming soon)`} /></span>}
                  </li>
                ))}
              </ul>
              {/* Installing the store as an app: always here, unlike the one-off offer. Hidden inside the app. */}
              <InstallAppButton className="footer-install"><Smartphone size={17} aria-hidden="true" /> Get the App</InstallAppButton>
            </div>
          </div>

          {navGroups.map(({ title, Icon, links }) => (
            <nav key={title} className="footer-group" aria-label={title}>
              <h2><Icon aria-hidden="true" /> {title}</h2>
              <ul>
                {links.map((link) => (
                  <li key={link.label}>
                    <Link to={link.to} onClick={link.to === "/#categories" ? handleCategoryClick : undefined}>{link.label}</Link>
                  </li>
                ))}
              </ul>
              {title === "Partner With Us" && (
                <Link to="/delivery-partner/apply" className="footer-deliver"><Truck aria-hidden="true" /> Become a Delivery Partner</Link>
              )}
            </nav>
          ))}

          <div className="footer-contact">
            <h2><Headset aria-hidden="true" /> Get in Touch</h2>
            <ul>
              {contacts.map(({ Icon, label, value }, index) => (
                <li key={index}>
                  <span className="footer-contact-icon" aria-hidden="true"><Icon /></span>
                  <div>
                    <span className="footer-contact-label">{label}</span>
                    <span className="footer-contact-value">{value}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <p>&copy; {new Date().getFullYear()} {siteName}. All rights reserved.</p>
          <ul className="footer-policies" aria-label="Policies">
            {policies.map(({ label, to }) => <li key={label}>{to ? <Link to={to}>{label}</Link> : label}</li>)}
          </ul>
          <ul className="footer-highlights" aria-label="Store highlights">
            {highlights.map(({ Icon, text }) => <li key={text}><Icon aria-hidden="true" /> {text}</li>)}
          </ul>
        </div>
      </div>
    </footer>
  );
}
