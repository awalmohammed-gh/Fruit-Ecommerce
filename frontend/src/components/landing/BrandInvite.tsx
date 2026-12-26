/**
 * BrandInvite: the home page's banner that invites businesses to advertise, right below the popular products (the
 * owner's choice), and BrandHeroSlide, the same invitation as a slide in the hero. Module: components/landing.
 * BrandScene is the drawn laptop and phone; in the banner an example advert moves through the three places it can
 * stand in (usePlaceTour), and the buttons show each one. Both lead to /promote-your-brand, which explains it before
 * the request form. The pictures load lazily, and their space is kept, so nothing jumps.
 * Phones don't show the banner (BrandInvite.module.css); there the hero slide and "Advertise Your Brand" in the What
 * we offer row lead to the page. Staff hide each one in Admin → Settings → Homepage sections: the banner is
 * "brandInvite", the slide "brandSlide".
 */
import { useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Grid2X2, Layers, Monitor } from "lucide-react";
import { usePlaceTour } from "../../hooks/usePlaceTour";
import { BRAND_PLACES, type BrandPlace } from "../../frontApisRoute/brands";
import StoreIcon from "../brand/StoreIcon";
import styles from "./BrandInvite.module.css";

const art = (name: string) => `/content/brand-tour-${name}.webp`;
const icons = { "home-banner": Monitor, "home-row": Layers, category: Grid2X2 };
const foods = ["mangoes", "avocados", "oranges", "category-bakery"];

function StoreBrand({ className }: { className: string }) {
  // The logo is decoration: the words next to it already say GreenFarm.
  return <span className={`${styles.brand} ${className}`} aria-hidden="true"><StoreIcon size={36} />GreenFarm</span>;
}

function Shelf({ category = false }: { category?: boolean }) {
  return <div className={styles.shelf}>
    <strong>{category ? "Fresh produce" : "Popular products"}</strong>
    <div>{foods.map(name => <img key={name} src={`/content/optimized/${name}-160.webp`} loading="lazy" alt="" />)}</div>
  </div>;
}

function DeviceScreen({ phone = false, place }: { phone?: boolean; place: BrandPlace }) {
  const device = phone ? "phone" : "wide";
  const poster = <img className={styles.poster} src={art(device + "-ad")} loading="lazy" alt="" />;
  return <div className={phone ? styles.phone : styles.laptop} data-place={place}>
    <div className={styles.reel}>
      <div className={styles.frame}><img className={styles.home} src={art(device + "-home")} alt="" loading="lazy" /></div>
      <div className={styles.frame}><Shelf />{poster}<strong className={styles.nextRow}>Affordable finds</strong></div>
      <div className={styles.frame}><Shelf category />{poster}</div>
    </div>
  </div>;
}

function BrandScene({ place }: { place?: BrandPlace }) {
  return (
      <div className={styles.scene} aria-hidden="true">
        <img
          className={styles.artwork}
          src={art("scene")}
          width="1368"
          height="695"
          loading="lazy"
          draggable={false}
          alt=""
        />
        <StoreBrand className={styles.laptopBrand} />
        <StoreBrand className={styles.phoneBrand} />
        {place && <><DeviceScreen place={place} /><DeviceScreen place={place} phone /></>}
      </div>
  );
}

export function BrandHeroSlide({ active }: { active: boolean }) {
  const Heading = active ? "h1" : "h2";
  return <Link to="/promote-your-brand" className={styles.heroSlide} draggable={false} data-hero-swipe>
    <div className={styles.heroWords}>
      <StoreBrand className={styles.logo} />
      <Heading>Advertise your brand on GreenFarm</Heading>
      <span className={styles.go} aria-hidden="true">Advertise your brand <ArrowRight size={16} /></span>
    </div>
    <BrandScene />
  </Link>;
}

export default function BrandInvite() {
  const section = useRef<HTMLElement>(null);
  const tour = usePlaceTour(section);
  const place = tour.place ?? "home-banner";
  return (
    <section
      ref={section}
      id="your-brand"
      className={styles.invite}
      aria-labelledby="your-brand-heading"
    >
      <div className={styles.words}>
        <StoreBrand className={styles.logo} />
        <h2 id="your-brand-heading">Advertise your brand on GreenFarm</h2>
        <p>
          People see it while they shop for food. Send us your picture, or let
          us design it for you.
        </p>
        <div
          className={styles.places}
          role="group"
          aria-label="Preview an ad placement"
        >
          {BRAND_PLACES.map(({ value, label }) => {
            const Icon = icons[value];
            return (
              <button
                key={value}
                type="button"
                aria-pressed={value === place}
                onClick={() => tour.choose(value)}
              >
                <Icon size={18} />
                {label}
              </button>
            );
          })}
        </div>
        <Link to="/promote-your-brand" className={styles.go}>
          Advertise your brand
          <ArrowRight size={18} />
        </Link>
      </div>
      <BrandScene place={place} />
    </section>
  );
}
