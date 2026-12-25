// Storefront addresses, in one place so every link uses the readable, indexable form.

/** /products/cheese-200g (or the ID for products saved in an old cart before slugs existed). */
export const productPath = (product: { _id: string; slug?: string | undefined }) => `/products/${product.slug || product._id}`;

/** /category/dairy-eggs */
export const categoryPath = (slug: string) => `/category/${slug}`;

/** Public marketplace profile within the existing storefront. */
export const vendorPath = (slug: string) => `/vendors/${encodeURIComponent(slug)}`;
/** A promotion campaign's storefront page (Phase 10 step 5). */
export const promotionPath = (slug: string) => `/promotions/${encodeURIComponent(slug)}`;

/** A WhatsApp chat with this phone number. WhatsApp wants digits only, with Ghana's 233 in place of the leading 0. */
export const whatsappLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "").replace(/^(233)?0(?=\d{9}$)/, "233")}`;

// Built-in pictures in public/content that also ship as WebP, at about half (hero) to a tenth (van) of the bytes.
// The original files stay: saved content points at them, and sharing previews use the JPEG.
const WEBP_COPIES = new Set(["/content/hero-banner.jpg", "/content/delivery-van.png"]);

// Resized WebP copies of the built-in photos, at /content/optimized/<name>-<width>.webp. Never wider than the
// original. The originals stay where they are: saved content, sharing previews and old links point at them.
const HERO = [640, 960, 1280];
const BANNER = [640, 960, 1280, 1600, 1920];
const SQUARE = [160, 320];
export const STATIC_WIDTHS: Readonly<Record<string, readonly number[]>> = {
  "/content/greenfarm-hero.jpg": [...HERO, 1727],
  "/content/hero-orchard-fruits.jpg": [...HERO, 1376],
  "/content/hero-garden-vegetables.jpg": [...HERO, 1376],
  "/content/hero-banner.jpg": BANNER,
  // The home page carousel's photos (December 2026).
  "/content/hero-grocery-bags.jpg": BANNER,
  "/content/hero-tropical-fruits.jpg": BANNER,
  "/content/hero-market-family.jpg": BANNER,
  "/content/hero-plantain-yam.jpg": [...HERO, 1600, 1774],
  "/content/hero-seller-market.jpg": [...HERO, 1600, 1672],
  "/content/market-hero.jpg": BANNER,
  // The seller welcome page's illustration (/sell): a see-through background, so it needs a light panel behind it.
  "/content/seller-market-stall.png": HERO,
  "/content/offers-hero.jpg": BANNER,
  "/content/delivery-banner.jpg": BANNER,
  // The promotional flyer on the seller's Home page, until the Super Admin uploads another picture (utils/boostFlyer.ts).
  "/content/boost-flyer.jpg": BANNER,
  "/content/offers-basket.jpg": BANNER,
  "/content/offers-fresh.jpg": BANNER,
  "/content/offers-pantry.jpg": BANNER,
  "/content/category-fruits-vegetables.jpg": [...SQUARE, 480],
  "/content/category-dairy-eggs.jpg": [...SQUARE, 480],
  "/content/category-meat-seafood.jpg": [...SQUARE, 480],
  "/content/category-bakery.jpg": [...SQUARE, 480],
  "/content/category-beverages.jpg": [...SQUARE, 480],
  "/content/category-pantry-staples.jpg": [...SQUARE, 480],
  "/content/category-frozen-foods.jpg": [...SQUARE, 512],
  "/content/category-personal-care.jpg": [...SQUARE, 480],
  "/content/category-baby-care.jpg": [...SQUARE, 512],
  "/content/category-snacks.jpg": [...SQUARE, 480],
  "/content/mangoes.jpg": [...SQUARE, 480],
  "/content/avocados.jpg": [...SQUARE, 480],
  "/content/oranges.jpg": [...SQUARE, 480],
};

/** Widths Cloudinary is asked for in a srcset (it never enlarges a picture: c_limit). */
const CLOUDINARY_WIDTHS = [160, 320, 480, 640, 960, 1280, 1600, 1920];
const CLOUDINARY_MARKER = "/image/upload/";
const isCloudinary = (url: string) => url.includes("res.cloudinary.com") && url.includes(CLOUDINARY_MARKER);

/** The first width at least as wide as needed, or the widest there is. */
const atLeast = (widths: readonly number[], width: number) => widths.find((value) => value >= width) ?? widths[widths.length - 1]!;
const staticCopy = (url: string, width: number) => url.replace(/^\/content\/(.+)\.(jpe?g|png)$/, `/content/optimized/$1-${width}.webp`);

/**
 * A smaller copy of an image for the size it is shown at. Cloudinary resizes on request
 * (and serves WebP/AVIF where the browser supports it); built-in pictures use a resized WebP copy;
 * other image hosts are returned unchanged.
 */
export function sizedImage(url: string, width: number) {
  const widths = STATIC_WIDTHS[url];
  if (widths) return staticCopy(url, atLeast(widths, width));
  if (WEBP_COPIES.has(url)) return url.replace(/\.(jpe?g|png)$/, ".webp");
  if (!isCloudinary(url)) return url;
  return url.replace(CLOUDINARY_MARKER, `${CLOUDINARY_MARKER}f_auto,q_auto,c_limit,w_${width}/`);
}

/**
 * src, srcSet and sizes for an <img>, so each screen downloads only the copy it needs.
 * `width` is the widest copy the layout can use (the fallback src); `sizes` is how wide the picture is drawn.
 * Pictures from other hosts get just a src.
 */
export function responsiveImage(url: string, width: number, sizes: string): { src: string; srcSet?: string; sizes?: string } {
  const src = sizedImage(url, width);
  const widths = STATIC_WIDTHS[url] ?? (isCloudinary(url) ? CLOUDINARY_WIDTHS : null);
  if (!widths) return { src };
  const largest = atLeast(widths, width);
  const srcSet = widths.filter((value) => value <= largest).map((value) => `${sizedImage(url, value)} ${value}w`).join(", ");
  return { src, srcSet, sizes };
}

/** A CSS background-image value for a picture set in the admin, at the width it is drawn. */
export const backgroundImage = (url: string, width: number) => `url("${sizedImage(url, width)}")`;
