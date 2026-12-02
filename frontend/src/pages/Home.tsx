import { Link } from "react-router-dom";
import { ArrowRight, Bike, Leaf, ShieldCheck, Truck } from "lucide-react";
import Hero from "../components/landing/Hero";
import HomeCategories from "../components/landing/HomeCategories";
import PopularProduct from "../components/landing/PopularProduct";
import PromoBanners from "../components/landing/PromoBanner";
import DeliveryMeter from "../components/landing/DeliveryMeter";
import DealsShelf from "../components/landing/DealsShelf";
import CategoryAisles from "../components/landing/CategoryAisles";
import { useSiteContent } from "../hooks/useSiteContent";
import { useNearViewport } from "../hooks/useNearViewport";
import ContentLink from "../components/common/ContentLink";
import { backgroundImage, responsiveImage } from "../utils/links";
import "./home.css";

const benefits = [
  {
    Icon: Leaf,
    title: "Farm-fresh quality",
    description: "Sourced from trusted farms",
  },
  {
    Icon: Truck,
    title: "Fast, reliable delivery",
    description: "To your doorstep in Accra",
  },
  {
    Icon: ShieldCheck,
    title: "Secure payment",
    description: "Pay safely & conveniently",
  },
];
const seasonal = [
  {
    query: "mango",
    title: "Sweet, juicy mangoes",
    description: "Fresh picks for your fruit bowl",
    label: "Shop Mangoes",
    image: "/content/mangoes.jpg",
  },
  {
    query: "avocado",
    title: "Creamy avocados",
    description: "Perfect for your favourite meals",
    label: "Shop Avocados",
    image: "/content/avocados.jpg",
  },
  {
    query: "orange",
    title: "Fresh, vitamin-rich oranges",
    description: "A natural boost for your day",
    label: "Shop Oranges",
    image: "/content/oranges.jpg",
  },
];
export default function Home() {
  const { data } = useSiteContent();
  const partner = data?.ads.partner;
  const delivery = data?.banners.find(
    (banner) => banner.placement === "home-middle",
  );
  // The delivery banner's photo is a CSS background, which browsers fetch with the page wherever it is;
  // it sits near the bottom, so it is only switched on when the shopper scrolls close to it.
  const { ref: deliveryRef, near: deliveryNear } = useNearViewport();
  const configuredBenefits = data?.sections.features;
  const shownBenefits =
    configuredBenefits && configuredBenefits[0]?.title !== "Fresh selection"
      ? configuredBenefits.map((item, index) => ({
          ...item,
          Icon: benefits[index % benefits.length]!.Icon,
        }))
      : benefits;
  return (
    <div className="greenfarm-home">
      <div className="home-hero-wrap">
        <Hero />
      </div>
      <div className="home-container home-meter-wrap">
        <DeliveryMeter />
      </div>
      <div className="home-container home-sections">
        <PromoBanners placement="home-top" />
        <HomeCategories />
        <PopularProduct />
        <DealsShelf />
        <CategoryAisles to={2} />
        {(!data || delivery) && (
          <section
            ref={deliveryRef}
            data-near={deliveryNear || undefined}
            style={
              deliveryNear &&
              delivery?.image &&
              ![
                "/content/delivery-van.png",
                "/content/delivery-van.webp",
              ].includes(delivery.image)
                ? { backgroundImage: backgroundImage(delivery.image, 1920) }
                : undefined
            }
            className="home-delivery home-photo-banner"
            aria-labelledby="delivery-heading"
          >
            <div>
              <h2 id="delivery-heading">
                {delivery?.title || "Your weekly shop."}
                <br />
                <span>{delivery?.highlight || "Without the trip."}</span>
              </h2>
              <p>
                {delivery?.description ||
                  "More time for the things you love. Shop fresh produce, pantry staples and everyday essentials, and we'll deliver them safely to your doorstep in Accra."}
              </p>
              <ContentLink
                to={delivery?.buttonLink || "/products"}
                className="home-button light"
              >
                {delivery?.buttonText || "Start Shopping"} <ArrowRight />
              </ContentLink>
            </div>
          </section>
        )}
        <PromoBanners placement="home-middle" excludeId={delivery?._id} />
        <CategoryAisles from={2} />
        <section className="home-seasonal" aria-labelledby="seasonal-heading">
          <div className="home-section-heading">
            <div>
              <p className="home-eyebrow">Fresh this week</p>
              <h2 id="seasonal-heading">In season, at their best.</h2>
              <p>Discover what's fresh and find your favourites right now.</p>
            </div>
            <Link to="/category/fruits-vegetables">
              View all fresh picks <ArrowRight />
            </Link>
          </div>
          <div className="seasonal-grid">
            {seasonal.map((item) => (
              <Link
                key={item.query}
                to={`/search?q=${item.query}`}
                className="seasonal-card"
              >
                <img
                  {...responsiveImage(item.image, 480, "155px")}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width="240"
                  height="240"
                />
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                  <span>
                    {item.label} <ArrowRight />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
        {(!data || partner) && (
          <section className="home-partner" aria-labelledby="partner-heading">
            <img
              {...responsiveImage("/content/delivery-banner.jpg", 640, "(max-width: 767px) 16rem, 18rem")}
              alt="GreenFarm grocery delivery partner"
              loading="lazy"
              decoding="async"
              width="235"
              height="92"
            />
            <Bike aria-hidden="true" />
            <div>
              <h2 id="partner-heading">Become a delivery partner</h2>
              <p>
                {partner?.description ||
                  "Earn with GreenFarm and be part of a trusted, growing team bringing fresh groceries to homes across Accra."}
              </p>
            </div>
            <ContentLink
              to={partner?.ctaLink || "/delivery-partner/apply"}
              className="home-button outline"
            >
              Apply Now <ArrowRight />
            </ContentLink>
          </section>
        )}
        <PromoBanners placement="home-bottom" />
        {/* The store's services close the page, just above the footer. */}
        {shownBenefits.length > 0 && (
          <section
            className="home-benefits"
            aria-label="Why shop with GreenFarm"
          >
            {shownBenefits.map(({ Icon, title, description }) => (
              <div key={title}>
                <span className="benefit-icon">
                  <Icon />
                </span>
                <div>
                  <h2>{title}</h2>
                  <p>{description}</p>
                </div>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
