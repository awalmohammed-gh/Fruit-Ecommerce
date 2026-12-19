/**
 * Storefront footer, including shopping, customer help and business application links.
 * Seller Center Phase D adds "Seller Application Status" (/sell/status), like the delivery partners' status link.
 * The phone, email and address come from useStoreContact, shared with the Help page and the product page.
 */
import type { MouseEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Banknote, Clock, Leaf, Mail, MapPin, Phone, Truck } from "lucide-react";
import { useSiteContent, useStoreContact } from "../hooks/useSiteContent";
import StoreIcon from "../components/brand/StoreIcon";
import InstallAppButton from "../components/pwa/InstallApp";
import "./footer.css";

interface FooterLink {
  label: string;
  to: string;
}

const navGroups: { title: string; links: FooterLink[] }[] = [
  {
    title: "Shop",
    links: [
      { label: "All Groceries", to: "/products" },
      { label: "Vegetables & Herbs", to: "/category/vegetables-herbs" },
      { label: "Fresh Fruits", to: "/category/fresh-fruits" },
      { label: "Organic Picks", to: "/products?organic=true" },
      { label: "Deals & Offers", to: "/deals" },
      { label: "Marketplace Vendors", to: "/vendors" },
      { label: "Shop by Category", to: "/#categories" },
    ],
  },
  {
    title: "Customer Care",
    links: [
      { label: "My Account", to: "/account" },
      { label: "Track Your Order", to: "/my-orders" },
      { label: "Delivery Addresses", to: "/my-address" },
      { label: "Shopping Basket", to: "/cart" },
      { label: "Help & Support", to: "/account/help" },
    ],
  },
  {
    title: "Partner With Us",
    links: [
      { label: "Sell on GreenFarm", to: "/sell" },
      { label: "Seller Dashboard", to: "/seller" },
      { label: "Seller Application Status", to: "/sell/status" },
      { label: "Become a Delivery Partner", to: "/delivery-partner/apply" },
      { label: "Check Application Status", to: "/delivery-partner/status" },
      { label: "Partner Sign In", to: "/delivery-partner/login" },
    ],
  },
];

const highlights = [
  { Icon: Leaf, text: "Farm-Fresh Quality" },
  { Icon: Truck, text: "Accra Doorstep Delivery" },
  { Icon: Banknote, text: "Cash on Delivery" },
];

export default function Footer() {
  const { data } = useSiteContent();
  const { pathname } = useLocation();
  const store = data?.store;
  const siteName = data?.seo?.siteName || "GreenFarm";

  const description =
    store?.description ||
    "Your trusted online supermarket for farm-fresh produce, bakery favourites, and everyday essentials delivered across Accra.";
  const { phone, email, address } = useStoreContact();

  const handleCategoryClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/") return;
    const target = document.getElementById("categories");
    if (!target) return;
    event.preventDefault();
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  };

  return (
    <footer className="store-footer">
      <div className="footer-main store-container">
        <div className="footer-brand">
          <Link to="/" className="footer-wordmark" aria-label={`${siteName} home`}>
            <StoreIcon size={38} tile />
            <span>{siteName}</span>
          </Link>
          <p className="footer-summary">{description}</p>
          <span className="footer-grown">
            <Leaf size={15} aria-hidden="true" />
            Fresh from farm to home
          </span>
        </div>

        {navGroups.map((group) => (
          <nav key={group.title} className="footer-group" aria-label={group.title}>
            <h2>{group.title}</h2>
            <ul>
              {group.links.map((link) => (
                <li key={link.label}>
                  {link.to === "/#categories" ? (
                    <Link to={link.to} onClick={handleCategoryClick}>
                      {link.label}
                    </Link>
                  ) : (
                    <Link to={link.to}>{link.label}</Link>
                  )}
                </li>
              ))}
              {/* Installing the store as an app: always here, unlike the one-off offer. Hidden inside the app. */}
              {group.title === "Customer Care" && <li><InstallAppButton className="footer-install" /></li>}
            </ul>
          </nav>
        ))}

        <div className="footer-contact">
          <h2>Get in Touch</h2>
          <ul>
            {phone && (
              <li>
                <span className="footer-contact-icon" aria-hidden="true">
                  <Phone size={15} />
                </span>
                <div>
                  <span className="footer-contact-label">Call us</span>
                  <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a>
                </div>
              </li>
            )}
            {email && (
              <li>
                <span className="footer-contact-icon" aria-hidden="true">
                  <Mail size={15} />
                </span>
                <div>
                  <span className="footer-contact-label">Email</span>
                  <a href={`mailto:${email}`}>{email}</a>
                </div>
              </li>
            )}
            {address && (
              <li>
                <span className="footer-contact-icon" aria-hidden="true">
                  <MapPin size={15} />
                </span>
                <div>
                  <span className="footer-contact-label">Location</span>
                  <span>{address}</span>
                </div>
              </li>
            )}
            <li>
              <span className="footer-contact-icon" aria-hidden="true">
                <Clock size={15} />
              </span>
              <div>
                <span className="footer-contact-label">Delivery hours</span>
                <span>Daily · 7:00 AM – 8:00 PM</span>
              </div>
            </li>
          </ul>
        </div>
      </div>

      <div className="footer-bottom-wrap">
        <div className="footer-bottom store-container">
          <p className="footer-copy">
            &copy; {new Date().getFullYear()} {siteName}. All rights reserved.
          </p>

          <ul className="footer-highlights" aria-label="Store highlights">
            {highlights.map(({ Icon, text }) => (
              <li key={text}>
                <Icon size={14} aria-hidden="true" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
