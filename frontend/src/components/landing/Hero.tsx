/**
 * Hero: the home page's carousel of slides set in Admin → Settings → Hero. Module: components/landing.
 * HeroView draws the slides (also used by the admin preview with unsaved changes): a seamless loop with swipe, arrows,
 * dots and autoplay that starts once the first photo has loaded. Only the first photo loads at once, because it is the
 * page's largest paint; the rest follow. Hero reads the saved slides through useSiteContent.
 */
import { useEffect, useRef, useState, type PointerEvent, type TransitionEvent } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Leaf } from "lucide-react";
import ContentLink from "../common/ContentLink";
import { useSiteContent } from "../../hooks/useSiteContent";
import { responsiveImage } from "../../utils/links";
import type { HeroSlide } from "../../frontApisRoute/content";
import "./hero.css";

interface HeroViewProps {
  slides: HeroSlide[];
  autoplaySeconds: number;
  preview?: boolean;
  start?: number;
}

const DEFAULT_AUTOPLAY_SECONDS = 5;
// How wide the slide photo is drawn. It covers the banner, so on phones (a tall, narrow banner) the photo is
// wider than the screen: about 1.9 × the banner's 15–17.5rem height. On wider screens it is the banner's width.
const HERO_SIZES = "(max-width: 767px) 38rem, (min-width: 1660px) 96rem, calc(100vw - 4rem)";
const PREVIOUS_HERO_IMAGE = "/content/greenfarm-hero.jpg";

const DEFAULT_HERO_SLIDES: HeroSlide[] = [
  {
    image: "/content/delivery-banner.jpg",
    label: "Fresh & Healthy",
    heading: "Fresh groceries, delivered to your",
    highlight: "doorstep.",
    description: "Quality produce. Great prices.",
    primaryText: "Shop now",
    primaryLink: "/products",
    secondaryText: "",
    secondaryLink: "",
    active: true,
  },
  {
    image: "/content/hero-orchard-fruits.jpg",
    label: "Sun-Ripened Orchard Picks",
    heading: "Sweet Mangoes, Citrus",
    highlight: "& Tropical Fruits.",
    description:
      "Golden mangoes, juicy sliced oranges, sweet pineapples, green grapes, crisp red apples and ripe bananas at peak ripeness.",
    primaryText: "Shop Fresh Fruits",
    primaryLink: "/category/fresh-fruits",
    secondaryText: "Today's Deals",
    secondaryLink: "/deals",
    active: true,
  },
  {
    image: "/content/hero-garden-vegetables.jpg",
    label: "Crisp Garden Harvest",
    heading: "Leafy Greens, Vine Tomatoes",
    highlight: "& Fresh Vegetables.",
    description:
      "Curly lettuce, broccoli florets, vine-ripened tomatoes, sweet bell peppers, crunchy carrots and cucumbers fresh from the field.",
    primaryText: "Shop Vegetables",
    primaryLink: "/category/vegetables-herbs",
    secondaryText: "All Produce",
    secondaryLink: "/products",
    active: true,
  },
  {
    // The same photo as the delivery partner banner further down the home page.
    image: "/content/delivery-banner.jpg",
    label: "Delivery Partners",
    heading: "Become a GreenFarm",
    highlight: "Delivery Partner.",
    description:
      "Help GreenFarm deliver fresh groceries to homes across Accra. Apply online, then check your application any time with your reference number.",
    primaryText: "Apply to Deliver",
    primaryLink: "/delivery-partner/apply",
    secondaryText: "Check Application Status",
    secondaryLink: "/delivery-partner/status",
    active: true,
  },
];

const LEGACY_HERO_IMAGES = new Set([
  "/content/hero-banner.jpg",
  "/content/hero-banner.webp",
]);

function isFactorySingleHero(slides: HeroSlide[]) {
  if (slides.length !== 1) return false;
  const only = slides[0]!;
  return (
    (only.heading === "Fresh Produce," && only.highlight === "Better Living.") ||
    (only.heading === "The market comes to" && only.highlight === "your kitchen.")
  );
}

function resolveSlideImage(image: string) {
  if (!image) return "";
  return LEGACY_HERO_IMAGES.has(image) ? PREVIOUS_HERO_IMAGE : image;
}

export function HeroView({ slides, autoplaySeconds, preview = false, start = 0 }: HeroViewProps) {
  const count = slides.length;
  const isSlider = count > 1;
  const safeStart = Math.min(Math.max(start, 0), Math.max(count - 1, 0));

  // Seamless loop track: [lastClone, ...slides, firstClone] when isSlider is true.
  // Real slides sit at track positions 1..count so advancing from the last slide to the first glides forward smoothly.
  const [trackIndex, setTrackIndex] = useState(isSlider ? safeStart + 1 : 0);
  const [instant, setInstant] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  // The first slide's photo is the largest paint on the page, so the other photos wait until it has loaded
  // (or until the shopper moves the carousel). The admin preview shows every slide at once.
  const firstImage = resolveSlideImage(slides[safeStart]?.image ?? "");
  const [primed, setPrimed] = useState(preview || !firstImage);
  const section = useRef<HTMLElement>(null);
  const swipeFrom = useRef<number | null>(null);
  const pendingStep = useRef<number | null>(null);

  const activeIndex = isSlider
    ? (((trackIndex - 1) % count) + count) % count
    : 0;

  const trackSlides = isSlider
    ? [slides[count - 1]!, ...slides, slides[0]!]
    : slides;

  const intervalSeconds = autoplaySeconds > 0 ? autoplaySeconds : DEFAULT_AUTOPLAY_SECONDS;

  // Pre-decode the slide photos once they may load, so the first transition never hitches on rasterization.
  // Decoding the <img> elements themselves reuses the copy their srcset picked: no second download.
  useEffect(() => {
    if (!primed) return;
    section.current?.querySelectorAll<HTMLImageElement>("img.home-hero-photo").forEach((img) => {
      void img.decode?.().catch(() => {});
    });
  }, [primed, slides]);

  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Re-enable smooth CSS transitions right after an invisible clone snap commits to the DOM.
  useEffect(() => {
    if (!instant) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setInstant(false);
        if (pendingStep.current !== null) {
          const next = pendingStep.current;
          pendingStep.current = null;
          setTrackIndex(next);
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [instant]);

  const go = (step: number) => {
    if (!isSlider) return;
    setPrimed(true);
    setTrackIndex((current) => {
      if (step > 0 && current >= count + 1) {
        pendingStep.current = 2;
        setInstant(true);
        return 1;
      }
      if (step < 0 && current <= 0) {
        pendingStep.current = count - 1;
        setInstant(true);
        return count;
      }
      setInstant(false);
      return current + step;
    });
  };

  const goTo = (target: number) => {
    if (!isSlider || target === activeIndex) return;
    setPrimed(true);
    setInstant(false);
    setTrackIndex(target + 1);
  };

  useEffect(() => {
    // Autoplay starts once the first photo is in, so the next slide never arrives without its picture.
    if (!isSlider || preview || tabHidden || !primed) return;
    const timer = window.setTimeout(() => {
      setTrackIndex((current) => {
        if (current >= count + 1) {
          pendingStep.current = 2;
          setInstant(true);
          return 1;
        }
        setInstant(false);
        return current + 1;
      });
    }, intervalSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [isSlider, preview, tabHidden, primed, trackIndex, count, intervalSeconds]);

  const handleTrackTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || !isSlider) return;
    if (trackIndex >= count + 1) {
      setInstant(true);
      setTrackIndex(1);
    } else if (trackIndex <= 0) {
      setInstant(true);
      setTrackIndex(count);
    }
  };

  const swipeStart = (event: PointerEvent) => {
    if ((event.target as HTMLElement).closest("a, button")) return;
    swipeFrom.current = event.clientX;
  };
  const swipeEnd = (event: PointerEvent) => {
    const from = swipeFrom.current;
    swipeFrom.current = null;
    if (from !== null && Math.abs(event.clientX - from) > 48) {
      go(event.clientX < from ? 1 : -1);
    }
  };

  return (
    <section
      ref={section}
      className={preview ? "home-hero home-hero-preview" : "home-hero store-container"}
      {...(isSlider
        ? {
            "aria-roledescription": "carousel",
            "aria-label": "Featured highlights",
            onPointerDown: swipeStart,
            onPointerUp: swipeEnd,
            onPointerCancel: () => {
              swipeFrom.current = null;
            },
          }
        : { "aria-labelledby": "hero-heading" })}
    >
      <div
        className={`home-hero-track${instant ? " is-instant" : ""}`}
        style={{ transform: `translate3d(-${trackIndex * 100}%, 0, 0)` }}
        onTransitionEnd={handleTrackTransitionEnd}
      >
        {trackSlides.map((item, slot) => {
          const isClone = isSlider && (slot === 0 || slot === count + 1);
          const realIndex = isSlider ? slot - 1 : 0;
          const isActiveReal = !isClone && realIndex === activeIndex;
          const src = resolveSlideImage(item.image);
          // The first photo (and the loop's copy of it) loads at once; the rest once `primed`.
          const isFirstPhoto = src === firstImage;
          const HeadingTag = isActiveReal ? "h1" : "h2";

          return (
            <div
              key={isClone ? `clone-${slot}` : (item._id ?? `slide-${realIndex}`)}
              className="home-hero-slide"
              aria-hidden={!isActiveReal || undefined}
              inert={!isActiveReal || undefined}
              {...(isSlider && isActiveReal
                ? {
                    role: "group",
                    "aria-roledescription": "slide",
                    "aria-label": `${activeIndex + 1} of ${count}`,
                  }
                : {})}
            >
              {src && (isFirstPhoto || primed) && (
                <img
                  className="home-hero-photo"
                  {...responsiveImage(src, 1920, HERO_SIZES)}
                  alt=""
                  loading="eager"
                  fetchPriority={realIndex === safeStart && !isClone ? "high" : "auto"}
                  decoding={isFirstPhoto ? "sync" : "async"}
                  draggable={false}
                  onLoad={isFirstPhoto ? () => setPrimed(true) : undefined}
                  onError={isFirstPhoto ? () => setPrimed(true) : undefined}
                />
              )}

              <div className="home-hero-overlay" aria-hidden="true" />

              <div className="home-hero-inner">
                <div className="home-hero-copy">
                  {item.label && (
                    <p className="home-hero-label">
                      <Leaf size={13} aria-hidden="true" />
                      <span>{item.label}</span>
                    </p>
                  )}

                  <HeadingTag
                    id={isActiveReal ? "hero-heading" : undefined}
                    className="home-hero-heading"
                  >
                    {item.heading}
                    {item.highlight && (
                      <>
                        {" "}
                        <span>{item.highlight}</span>
                      </>
                    )}
                  </HeadingTag>

                  {item.description && (
                    <p className="home-hero-description">{item.description}</p>
                  )}

                  {(item.primaryText || item.secondaryText) && (
                    <div className="home-hero-actions">
                      {item.primaryText && (
                        <ContentLink to={item.primaryLink} className="home-hero-primary">
                          {item.primaryText}
                          <ArrowRight size={15} aria-hidden="true" />
                        </ContentLink>
                      )}
                      {item.secondaryText && (
                        <ContentLink to={item.secondaryLink} className="home-hero-secondary">
                          {item.secondaryText}
                        </ContentLink>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {isSlider && (
        <div className="home-hero-controls" role="group" aria-label="Slide navigation">
          <div className="home-hero-dots">
            {slides.map((item, position) => (
              <button
                key={item._id ?? position}
                type="button"
                className="home-hero-dot"
                onClick={() => goTo(position)}
                aria-label={`Show slide ${position + 1}`}
                aria-current={position === activeIndex ? "true" : undefined}
              >
                <span />
              </button>
            ))}
          </div>

          <div className="home-hero-arrows">
            <button type="button" onClick={() => go(-1)} aria-label="Previous slide">
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next slide">
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

const Hero = () => {
  const { data } = useSiteContent();
  if (data?.hero.slides.length === 0) {
    return <h1 className="sr-only">{data.seo?.defaultTitle || "GreenFarm"}</h1>;
  }
  const slides = !data || isFactorySingleHero(data.hero.slides) ? DEFAULT_HERO_SLIDES : data.hero.slides;
  return <HeroView key={JSON.stringify(slides)} slides={slides} autoplaySeconds={data?.hero.autoplaySeconds || DEFAULT_AUTOPLAY_SECONDS} />;
};

export default Hero;
