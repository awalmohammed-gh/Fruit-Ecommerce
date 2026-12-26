/**
 * Platform metadata routes and sitemap. The sitemap includes products from the enabled catalogue.
 * It also names every open shop and running promotion (audit step 7, 2026-12-24).
 * Phase 16: the sitemap's products are sorted on the product index before the seller join.
 */
import type { Request, Response } from 'express';
import { publicListings } from '../services/publicCatalogue.js';
import Category from '../models/Category.js';
import PromotionCampaign, { runningCampaign } from '../models/PromotionCampaign.js';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { siteContent } from '../services/content.js';
import { SEO_DEFAULTS } from '../config/siteDefaults.js';
import { pageMeta } from '../services/seo.js';
import { HttpError } from '../middleware/errors.js';
import { catalogueCache, sharedCache } from '../middleware/cache.js';
import type { AppConfig } from '../types.js';

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
// The installed app's colours: the edge colour of the app (index.html theme-color, --gf-frame in the website's index.css)
// for the phone's own bars, so the screen reads as one piece, and the cream page background (--color-app-cream) for the splash screen while the app starts.
const APP_THEME_COLOR = '#fbfbf9';
const APP_BACKGROUND_COLOR = '#faf7f2';
// What install prompts and app lists show under the name. Deliberately short and separate from the search
// description (Admin, Settings, Search & sharing), which is written for search results.
const APP_DESCRIPTION = 'Shop fresh groceries and everyday essentials.';
// Made from the store's logo (the green G with a leaf). Maskable icons are the same tile without rounded corners
// (the device applies its own shape); the mark sits well inside the central safe area, so no shape crops it.
const APP_ICONS = [
  { src: '/icons/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icons/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/icons/pwa-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
  { src: '/icons/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];
// Home screens show about 12 characters under an icon.
const shortName = (name: string) => (name.length <= 12 ? name : name.split(/\s+/)[0]!.slice(0, 12));

const day = (date: Date | string | undefined) => (date ? new Date(date).toISOString().slice(0, 10) : undefined);

export function seoController(config: AppConfig) {
  const absolute = (url: string) => (/^https?:\/\//.test(url) ? url : `${config.siteUrl}${url}`);
  return {
    // GET /api/seo?path=/products/cheese-200g%3Fpage%3D2: the storefront calls this on every navigation.
    meta: async (req: Request, res: Response) => {
      const raw = typeof req.query.path === 'string' ? req.query.path : '';
      if (!raw.startsWith('/') || raw.startsWith('//') || raw.length > 600 || !URL.canParse(raw, 'http://storefront')) throw new HttpError(400, 'The page must be an address on this site, such as /products');
      const url = new URL(raw, 'http://storefront');
      const page = url.pathname;
      const meta = await pageMeta(page, Object.fromEntries(url.searchParams), config.siteUrl);
      // The shop's list pages are kept briefly like their lists (catalogueCache). Product and seller pages change with
      // the seller's eligibility, and searches vary, so they keep the default no-store policy.
      if (page === '/' || page === '/products' || page === '/deals' || page === '/vendors' || page.startsWith('/category/')) catalogueCache(res);
      res.json(meta);
    },

    // Public, indexable pages only, built from the database on each request.
    sitemap: async (_req: Request, res: Response) => {
      const [content, categories, products, vendors, campaigns] = await Promise.all([
        siteContent(),
        Category.find({ isActive: { $ne: false } }).select('slug updatedAt image seoImage').sort({ name: 1 }).lean(),
        publicListings({ slug: { $type: 'string' } }, [{ $project: { slug: 1, updatedAt: 1, image: 1 } }], undefined, [
          { $sort: { createdAt: -1, _id: -1 } },
        ]),
        Vendor.find(availableVendorStatus).select('slug updatedAt').sort({ _id: 1 }).lean(),
        PromotionCampaign.find(runningCampaign()).select('slug updatedAt').sort({ _id: 1 }).lean(),
      ]);
      const entry = (path: string, lastmod?: string, image?: string) => [
        '  <url>',
        `    <loc>${escapeXml(absolute(path))}</loc>`,
        ...(lastmod ? [`    <lastmod>${lastmod}</lastmod>`] : []),
        ...(image ? [`    <image:image><image:loc>${escapeXml(absolute(image))}</image:loc></image:image>`] : []),
        '  </url>',
      ].join('\n');
      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
        entry('/', day(content.updatedAt)),
        entry('/products', day(products[0]?.updatedAt)),
        entry('/categories'),
        entry('/deals'),
        entry('/vendors'),
        entry('/sell'),
        entry('/sell/terms'),
        entry('/promote-your-brand'),
        entry('/promote'),
        entry('/delivery-partner/apply'),
        ...categories.map((category) => entry(`/category/${category.slug}`, day(category.updatedAt), category.seoImage || category.image || undefined)),
        ...vendors.map((vendor) => entry(`/vendors/${vendor.slug}`, day(vendor.updatedAt))),
        ...campaigns.map((campaign) => entry(`/promotions/${campaign.slug}`, day(campaign.updatedAt))),
        ...products.map((product) => entry(`/products/${product.slug}`, day(product.updatedAt), product.image)),
        '</urlset>',
      ].join('\n');
      res.type('application/xml').send(xml);
    },

    // GET /manifest.webmanifest: what devices need to install the storefront as an app. The name comes from Admin,
    // Settings, Search & sharing, so a renamed store installs under its new name. If the database can't be read,
    // the built-in default keeps the app installable.
    manifest: async (_req: Request, res: Response) => {
      let seo: { siteName?: string | null } = SEO_DEFAULTS;
      try { seo = (await siteContent()).seo ?? SEO_DEFAULTS; } catch { /* defaults below */ }
      const name = seo.siteName?.trim() || SEO_DEFAULTS.siteName;
      sharedCache(res, 3600);
      res.type('application/manifest+json').send(JSON.stringify({
        id: '/', name, short_name: shortName(name),
        description: APP_DESCRIPTION,
        start_url: '/', scope: '/', display: 'standalone',
        theme_color: APP_THEME_COLOR, background_color: APP_BACKGROUND_COLOR,
        lang: 'en-GH', dir: 'ltr', categories: ['shopping', 'food'],
        icons: APP_ICONS,
      }));
    },

    // Keeps crawlers out of private areas. These areas are still protected by sign-in; this only avoids wasted crawling.
    robots: (_req: Request, res: Response) => {
      res.set('Cache-Control', 'public, max-age=3600').type('text/plain').send([
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /account',
        'Disallow: /checkout',
        'Disallow: /cart',
        'Disallow: /login',
        'Disallow: /my-orders',
        'Disallow: /my-address',
        'Disallow: /following',
        'Disallow: /recently-viewed',
        'Disallow: /wishlist',
        'Disallow: /notifications',
        'Disallow: /seller',
        'Disallow: /delivery-partner/',
        'Allow: /delivery-partner/apply',
        'Disallow: /delivery/',
        'Disallow: /search',
        'Disallow: /api/',
        '',
        `Sitemap: ${config.siteUrl}/sitemap.xml`,
        '',
      ].join('\n'));
    },
  };
}
