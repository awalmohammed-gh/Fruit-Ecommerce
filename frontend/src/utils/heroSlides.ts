/**
 * The slides at the top of the home page until the admin saves others (Admin → Settings → Hero). Module: utils.
 * The shop (components/landing/Hero.tsx) and the hero editor both read them here, so the editor always starts with what
 * shoppers see. Tested in tests/settings-pages.test.ts.
 */
import type { HeroSettings, HeroSlide } from "../frontApisRoute/content";

// The first photo is the page's largest paint, so it is the lightest of them.
export const DEFAULT_HERO_SLIDES: HeroSlide[] = [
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

/** A new shop is saved with one of these single heroes, which nobody chose: shoppers get the slides above instead. */
const STARTING_HEADINGS = ["Fresh Produce, Better Living.", "The market comes to your kitchen."];
const isStartingHero = (slide: HeroSlide) => STARTING_HEADINGS.includes(`${slide.heading} ${slide.highlight}`);

/** What the shop shows for the slides the server sends; undefined: they haven't arrived yet. */
export const shownSlides = (saved: HeroSlide[] | undefined) =>
  !saved || (saved.length === 1 && isStartingHero(saved[0]!)) ? DEFAULT_HERO_SLIDES : saved;

/** What the hero editor opens with: the saved hero, or the slides shoppers see while nobody has saved one. */
export const editableHero = (hero: HeroSettings): HeroSettings =>
  hero.mode === "single" && hero.single.active && isStartingHero(hero.single)
    ? { ...hero, mode: "slider", single: DEFAULT_HERO_SLIDES[0]!, slides: DEFAULT_HERO_SLIDES }
    : hero;
