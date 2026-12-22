/**
 * Hero: the home page's carousel of slides set in Admin → Settings → Hero. Module: components/landing.
 * HeroView draws the slides (also used by the admin preview with unsaved changes): a seamless loop with swipe, arrows,
 * dots and autoplay that starts once the first photo has loaded. The slides follow a dragging finger. On phones the
 * home page shows each slide as a card with the next one peeking in and the dots underneath (pages/home.css).
 * Only the first photo loads at once, because it is the page's largest paint. The others load as the carousel nears
 * them (the next slide, then the one after), so they don't compete with the product pictures; moving the carousel by
 * hand loads them all. Hero reads the saved slides through useSiteContent.
 * A paid brand advert (hooks/useBrandPicture.ts) is the second slide, never the first. It joins only while the first
 * slide is still showing, so the banner never jumps; otherwise it waits for the next visit. The whole slide is its link,
 * and it can still be swiped: a drag is not a click. When the admin has hidden every slide, it stands alone.
 */
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type TransitionEvent } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Leaf } from "lucide-react";
import BrandAdvert from "../brands/BrandAdvert";
import ContentLink from "../common/ContentLink";
import { useBrandPicture } from "../../hooks/useBrandPicture";
import { useSiteContent } from "../../hooks/useSiteContent";
import type { ShownPicture } from "../../frontApisRoute/brands";
import { responsiveImage } from "../../utils/links";
import type { HeroSlide } from "../../frontApisRoute/content";
import "./hero.css";

interface HeroViewProps {
  slides: HeroSlide[];
  partner?: ShownPicture | null;
  autoplaySeconds: number;
  preview?: boolean;
  start?: number;
}

const DEFAULT_AUTOPLAY_SECONDS = 5;
// How wide the slide photo is drawn. It covers the banner. On phones each slide is a card about 12rem tall, so a
// wide photo (up to 2.3:1) is drawn up to about 28rem wide. On wider screens it is the banner's width, which is the
// store's (--gf-store-width, index.css).
const HERO_SIZES = "(max-width: 767px) 30rem, (min-width: 1786px) 96rem, (min-width: 1376px) 86vw, calc(100vw - 4rem)";
// A brand's picture is never cut, so it is drawn no wider than the banner.
const HERO_PARTNER_SIZES = "(max-width: 767px) 92vw, (min-width: 1786px) 96rem, calc(100vw - 4rem)";
const PREVIOUS_HERO_IMAGE = "/content/greenfarm-hero.jpg";
// How far a finger must drag a slide before letting go moves the carousel, in pixels.
const SWIPE_DISTANCE = 48;

// Shown until the admin saves slides of their own (Admin → Settings → Hero). The first photo is the page's largest
// paint, so it is the lightest of the four.
const DEFAULT_HERO_SLIDES: HeroSlide[] = [
  {
    image: "/content/hero-grocery-bags.jpg",
    label: "Fresh & Healthy",
    heading: "Fresh groceries, delivered to your",
    highlight: "doorstep.",
    description: "Crisp vegetables, ripe fruit and pantry staples at great prices.",
    primaryText: "Shop now",
    primaryLink: "/products",
    secondaryText: "Shop Vegetables",
    secondaryLink: "/category/vegetables-herbs",
    active: true,
  },
  {
    image: "/content/hero-tropical-fruits.jpg",
    label: "Sun-Ripened Fruit",
    heading: "Oranges, Limes",
    highlight: "& Tropical Fruits.",
    description: "Juicy oranges, zesty limes, passion fruit, kiwi, avocado and coconut, picked at peak ripeness.",
    primaryText: "Shop Fresh Fruits",
    primaryLink: "/category/fresh-fruits",
    secondaryText: "Today's Deals",
    secondaryLink: "/deals",
    active: true,
  },
  {
    image: "/content/hero-market-family.jpg",
    label: "From the Market",
    heading: "Your weekly market shop,",
    highlight: "without the trip.",
    description: "Fresh fruit, vegetables and everyday staples from trusted sellers, packed for your family.",
    primaryText: "Shop now",
    primaryLink: "/products",
    secondaryText: "Browse Categories",
    secondaryLink: "/categories",
    active: true,
  },
  {
    image: "/content/hero-plantain-yam.jpg",
    label: "Kitchen Staples",
    heading: "Plantain, Yam",
    highlight: "& Fresh Roots.",
    description: "Firm green plantain and fresh yam for ampesi, kelewele and everyday cooking.",
    primaryText: "Shop Tubers & Plantain",
    primaryLink: "/category/tubers-roots-plantain",
    secondaryText: "All Produce",
    secondaryLink: "/products",
    active: true,
  },
  {
    image: "/content/hero-seller-market.jpg",
    label: "Sell on GreenFarm",
    heading: "Grow your business",
    highlight: "with GreenFarm.",
    description:
      "Farmers, market traders and shops: open your own store on GreenFarm and reach customers across Ghana.",
    primaryText: "Become a Seller",
    primaryLink: "/sell",
    secondaryText: "Meet Our Sellers",
    secondaryLink: "/vendors",
    active: true,
  },
];

// Where a built-in photo's subject is, when cropping it to the banner would cut it off (CSS object-position). The wide
// desktop banner shows only a horizontal band of a photo, the middle one unless a focus says otherwise: the seller's
// face is near the top of hers.
const PHOTO_FOCUS: Record<string, string> = {
  "/content/hero-seller-market.jpg": "75% 10%",
};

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

type Slide = HeroSlide & { partner?: ShownPicture };
const partnerSlide = (partner: ShownPicture): Slide => ({
  _id: `partner-${partner.id}`, image: "", label: "", heading: "", highlight: "", description: "", primaryText: "", primaryLink: "", secondaryText: "", secondaryLink: "", active: true, partner,
});

export function HeroView({ slides: own, partner = null, autoplaySeconds, preview = false, start = 0 }: HeroViewProps) {
  const [joined, setJoined] = useState<ShownPicture | null>(partner);
  const slides: Slide[] = joined ? [own[0]!, partnerSlide(joined), ...own.slice(1)] : own;
  const count = slides.length;
  const isSlider = count > 1;
  const safeStart = Math.min(Math.max(start, 0), Math.max(count - 1, 0));

  // Seamless loop track: [lastClone, ...slides, firstClone] when isSlider is true.
  // Real slides sit at track positions 1..count so advancing from the last slide to the first glides forward smoothly.
  const [trackIndex, setTrackIndex] = useState(isSlider ? safeStart + 1 : 0);
  const [instant, setInstant] = useState(false);
  if (partner && !joined && trackIndex === (isSlider ? 1 : 0)) {
    setJoined(partner);
    if (!isSlider) { setInstant(true); setTrackIndex(1); }
  }
  const [tabHidden, setTabHidden] = useState(false);
  // The first slide's photo is the largest paint on the page, so the other photos wait until it has loaded
  // (or until the shopper moves the carousel). The admin preview shows every slide at once.
  const firstImage = resolveSlideImage(slides[safeStart]?.image ?? "");
  const [primed, setPrimed] = useState(preview || !firstImage);
  // Set once the shopper moves the carousel by hand: any slide may be next, so every photo loads.
  const [allPhotos, setAllPhotos] = useState(preview);
  const [nextLoaded, setNextLoaded] = useState(false);
  const section = useRef<HTMLElement>(null);
  const swipeFrom = useRef<number | null>(null);
  const pendingStep = useRef<number | null>(null);
  // How far the shopper's finger has dragged the slides (px), so they follow it; 0 when not dragging.
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);

  const activeIndex = isSlider
    ? (((trackIndex - 1) % count) + count) % count
    : 0;

  // How many slides past the first one have their photos: the next slide's, then the one after it (which peeks in on
  // phones). It only grows, so a photo that was shown stays.
  const stepsFromStart = (index: number) => (index - safeStart + count) % count;
  const wantedReach = !primed ? 0 : allPhotos ? count : stepsFromStart(activeIndex) + (nextLoaded ? 2 : 1);
  const [reach, setReach] = useState(0);
  if (wantedReach > reach) setReach(wantedReach);
  const loadAllPhotos = () => {
    setPrimed(true);
    setAllPhotos(true);
  };

  // On phones the next slide peeks in at the right (hero.css), so the loop's end carries copies of the first two
  // slides: while the copy of the first is showing, the copy of the second is the one peeking.
  const trackSlides = isSlider
    ? [slides[count - 1]!, ...slides, slides[0]!, slides[1]!]
    : slides;

  const intervalSeconds = autoplaySeconds > 0 ? autoplaySeconds : DEFAULT_AUTOPLAY_SECONDS;

  // Pre-decode the slide photos once they may load, so the first transition never hitches on rasterization.
  // Decoding the <img> elements themselves reuses the copy their srcset picked: no second download.
  useEffect(() => {
    if (!primed) return;
    section.current?.querySelectorAll<HTMLImageElement>("img.home-hero-photo, .home-hero-partner img").forEach((img) => {
      void img.decode?.().catch(() => {});
    });
  }, [primed, reach, own, joined]);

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
    loadAllPhotos();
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
    loadAllPhotos();
    setInstant(false);
    setTrackIndex(target + 1);
  };

  useEffect(() => {
    // Autoplay starts once the first photo is in, so the next slide never arrives without its picture.
    if (!isSlider || preview || tabHidden || !primed || dragging) return;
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
  }, [isSlider, preview, tabHidden, primed, dragging, trackIndex, count, intervalSeconds]);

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

  // Swipes: the slides follow the finger (or mouse), and letting go past SWIPE_DISTANCE moves to the next or
  // previous slide; a shorter drag springs back. Presses on links and buttons are left alone so they still click, except
  // on a brand's slide, which is all link: there a drag swipes, and the click that ends it is dropped (dropDragClick).
  // Vertical scrolling stays the browser's (touch-action: pan-y), which cancels the drag.
  const dragged = useRef(false);
  const dropDragClick = (event: MouseEvent) => {
    if (dragged.current) event.preventDefault();
    dragged.current = false;
  };
  const swipeStart = (event: PointerEvent) => {
    dragged.current = false;
    if (!isSlider || (event.target as HTMLElement).closest("a:not(.home-hero-partner), button")) return;
    swipeFrom.current = event.clientX;
  };
  const swipeMove = (event: PointerEvent<HTMLElement>) => {
    const from = swipeFrom.current;
    if (from === null) return;
    const distance = event.clientX - from;
    if (!dragging) {
      if (Math.abs(distance) < 6) return;
      // Keep receiving the pointer's moves even when it leaves the banner.
      event.currentTarget.setPointerCapture?.(event.pointerId);
      loadAllPhotos();
      dragged.current = true;
      setDragging(true);
    }
    setDrag(distance);
  };
  const swipeStop = () => {
    swipeFrom.current = null;
    setDragging(false);
    setDrag(0);
  };
  const swipeEnd = (event: PointerEvent) => {
    const from = swipeFrom.current;
    swipeStop();
    if (from !== null && Math.abs(event.clientX - from) > SWIPE_DISTANCE) {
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
            onPointerMove: swipeMove,
            onPointerUp: swipeEnd,
            onPointerCancel: swipeStop,
            onClickCapture: dropDragClick,
          }
        : { "aria-labelledby": "hero-heading" })}
    >
      <div
        className={`home-hero-track${instant || dragging ? " is-instant" : ""}`}
        // One step is a slide's width less the part of the next slide that peeks in (--hero-next, phones only).
        style={{ transform: `translate3d(calc(${trackIndex} * (var(--hero-next, 0px) - 100%) + ${drag}px), 0, 0)` }}
        onTransitionEnd={handleTrackTransitionEnd}
      >
        {trackSlides.map((item, slot) => {
          const isClone = isSlider && (slot === 0 || slot > count);
          const realIndex = isSlider ? slot - 1 : 0;
          const isActiveReal = !isClone && realIndex === activeIndex;
          // The slide a copy stands in for, so both show (and load) the same photo at the same time.
          const photoIndex = isSlider ? (realIndex + count) % count : 0;
          const src = resolveSlideImage(item.image);
          // The first photo (and the loop's copy of it) loads at once; the rest as the carousel nears them (`reach`).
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
              {item.partner ? (
                <>
                  {isActiveReal && <h1 className="sr-only">GreenFarm</h1>}
                  {stepsFromStart(photoIndex) <= reach && (
                    <BrandAdvert advert={item.partner} fill className="home-hero-partner" sizes={HERO_PARTNER_SIZES} onLoad={() => setNextLoaded(true)} />
                  )}
                </>
              ) : <>
              {src && (isFirstPhoto || stepsFromStart(photoIndex) <= reach) && (
                <img
                  className="home-hero-photo"
                  {...responsiveImage(src, 1920, HERO_SIZES)}
                  alt=""
                  style={PHOTO_FOCUS[src] ? { objectPosition: PHOTO_FOCUS[src] } : undefined}
                  loading="eager"
                  fetchPriority={isFirstPhoto ? (isClone ? "auto" : "high") : "low"}
                  decoding={isFirstPhoto ? "sync" : "async"}
                  draggable={false}
                  onLoad={() => (isFirstPhoto ? setPrimed(true) : setNextLoaded(true))}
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
              </>}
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
  const partner = useBrandPicture("home-banner");
  if (data?.hero.slides.length === 0) {
    return <><h1 className="sr-only">{data.seo?.defaultTitle || "GreenFarm"}</h1>{partner && <BrandAdvert advert={partner} />}</>;
  }
  const slides = !data || isFactorySingleHero(data.hero.slides) ? DEFAULT_HERO_SLIDES : data.hero.slides;
  return <HeroView key={JSON.stringify(slides)} slides={slides} partner={partner} autoplaySeconds={data?.hero.autoplaySeconds || DEFAULT_AUTOPLAY_SECONDS} />;
};

export default Hero;
