/**
 * "What we offer": round buttons above Flash Deals, one for each thing GreenFarm offers, each opening its page.
 * Feature: storefront landing page. Not reusable outside the home page.
 * Props: affordable (the Affordable Finds price range, from the homepage settings).
 * When the buttons are wider than the page the row slides: by itself every few seconds (hooks/useAutoSlide.ts), by
 * swiping or the trackpad, and with arrows on wider screens. A pause button stops the timer. When they all fit, they
 * are centred and nothing moves. State: whether the row overflows and at which end it is, and whether it is paused.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bike, CalendarClock, ChevronLeft, ChevronRight, Coins, Headset, Heart, Leaf, Megaphone, PackageSearch, Pause, Play, Sparkles, Store, Tag, Wallet,
  type LucideIcon,
} from "lucide-react";
import { useAutoSlide } from "../../hooks/useAutoSlide";

const SECONDS = 3;
type Tone = "green" | "orange" | "gold" | "red" | "blue";

export default function StoreOffers({ affordable }: { affordable: { min: number; max: number } }) {
  const offers: { label: string; to: string; icon: LucideIcon; tone: Tone }[] = [
    { label: "Flash Deals", to: "/deals", icon: Tag, tone: "red" },
    { label: "New Arrivals", to: "/products?sort=newest", icon: Sparkles, tone: "gold" },
    { label: "Affordable Finds", to: `/products?minPrice=${affordable.min}&maxPrice=${affordable.max}&stock=in&sort=price_asc`, icon: Coins, tone: "green" },
    { label: "Pre-order", to: "/products?availability=preorder", icon: CalendarClock, tone: "blue" },
    { label: "Organic", to: "/products?organic=true", icon: Leaf, tone: "green" },
    { label: "Local Sellers", to: "/vendors", icon: Store, tone: "orange" },
    { label: "Track Order", to: "/my-orders", icon: PackageSearch, tone: "blue" },
    { label: "Wishlist", to: "/wishlist", icon: Heart, tone: "red" },
    { label: "Sell With Us", to: "/sell", icon: Wallet, tone: "green" },
    { label: "Deliver With Us", to: "/delivery-partner/apply", icon: Bike, tone: "orange" },
    { label: "Advertise", to: "/sell#advertise", icon: Megaphone, tone: "gold" },
    { label: "Help & Support", to: "/account/help", icon: Headset, tone: "blue" },
  ];
  const row = useRef<HTMLUListElement>(null);
  const [ends, setEnds] = useState({ back: false, forward: false });
  const [paused, setPaused] = useState(false);
  const slides = ends.back || ends.forward;
  useAutoSlide(row, slides && !paused, SECONDS);

  // Which way there is more to see: on scroll and whenever the row changes size. Re-renders only when that changes.
  useEffect(() => {
    const list = row.current;
    if (!list) return;
    const measure = () => {
      const back = list.scrollLeft > 4, forward = list.scrollLeft + list.clientWidth < list.scrollWidth - 4;
      setEnds((now) => (now.back === back && now.forward === forward ? now : { back, forward }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.addEventListener("scroll", measure, { passive: true });
    return () => { observer.disconnect(); list.removeEventListener("scroll", measure); };
  }, []);

  const slide = (direction: 1 | -1) => {
    const list = row.current;
    if (!list) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({ left: direction * list.clientWidth * 0.7, behavior: smooth ? "smooth" : "auto" });
  };

  return (
    <section id="offers" className="home-offers" aria-labelledby="offers-heading">
      <div className="home-section-heading">
        <h2 id="offers-heading">What we offer</h2>
        {slides && <button type="button" className="home-offers-pause" onClick={() => setPaused(!paused)} aria-label={paused ? "Start the moving row" : "Stop the moving row"}>
          {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
        </button>}
      </div>
      <div className="home-shelf-slider">
        {ends.back && <button type="button" className="home-shelf-slide home-shelf-slide-back" onClick={() => slide(-1)} aria-label="Show earlier offers"><ChevronLeft aria-hidden="true" /></button>}
        <ul ref={row} className="home-offers-row">
          {offers.map(({ label, to, icon: Icon, tone }) => (
            <li key={label}>
              <Link to={to} className="home-offer" data-tone={tone} draggable={false}>
                <span className="home-offer-round"><Icon aria-hidden="true" /></span>
                <span className="home-offer-name">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
        {ends.forward && <button type="button" className="home-shelf-slide home-shelf-slide-forward" onClick={() => slide(1)} aria-label="Show more offers"><ChevronRight aria-hidden="true" /></button>}
      </div>
    </section>
  );
}
