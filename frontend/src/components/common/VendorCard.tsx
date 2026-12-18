/**
 * Seller card for the vendor directory (/vendors) and the home page's sellers section. Feature: marketplace vendor
 * discovery (Phase 8). Reusable wherever a list of PublicVendor records is shown.
 * Props: vendor (public seller data from GET /api/vendors, optionally with up to three product previews) and
 * headingLevel (h2 on the directory page, where the cards are the main content; h3 inside a titled section).
 * Shows the logo, business name with the verified badge, business category, location, a two-line description,
 * product photo previews and a "View vendor" action. Stateless: no hooks or API calls; the parent loads the
 * vendors and handles loading, error and empty states.
 * The card is an <article>, not one large link, because it holds several links (the profile and each previewed
 * product) and links can't be nested. Only public fields are rendered; the server never sends anything else.
 * Also exports VendorLogo, used by the profile header.
 */
import { ArrowRight, MapPin, Store } from "lucide-react";
import { Link } from "react-router-dom";
import type { PublicVendor } from "../../frontApisRoute/vendors";
import { productPath, sizedImage, vendorPath } from "../../utils/links";
import { VerifiedVendor } from "./VendorLink";

/** The seller's logo in a rounded square, or a shop icon when the seller has no logo. Decorative (empty alt). */
export function VendorLogo({ vendor, size = "md" }: { vendor: PublicVendor; size?: "md" | "lg" }) {
  const box = size === "lg" ? "size-20 sm:size-24 rounded-3xl" : "size-14 rounded-2xl";
  return <span className={`grid ${box} shrink-0 place-items-center overflow-hidden bg-app-cream text-app-green`}>
    {vendor.logo ? <img src={sizedImage(vendor.logo, size === "lg" ? 240 : 160)} alt="" width={size === "lg" ? 96 : 56} height={size === "lg" ? 96 : 56} loading="lazy" className="size-full object-cover" />
      : <Store className="size-6" aria-hidden="true" />}
  </span>;
}

export default function VendorCard({ vendor, headingLevel = "h3" }: { vendor: PublicVendor; headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel;
  const profile = vendorPath(vendor.slug);
  return <article className="flex h-full flex-col rounded-2xl border border-app-border bg-white p-4 transition-colors hover:border-app-green/40">
    <div className="flex items-start gap-3">
      <VendorLogo vendor={vendor} />
      <div className="min-w-0">
        <Heading className="flex items-center gap-1.5 text-ui-body font-semibold text-app-green">
          <Link to={profile} className="wrap-anywhere underline-offset-2 hover:underline">{vendor.name}</Link>
          {vendor.verified && <VerifiedVendor />}
        </Heading>
        {vendor.businessCategory && <p className="mt-1 text-ui-caption text-app-text-light">{vendor.businessCategory}</p>}
        {vendor.location && <p className="mt-1 flex items-start gap-1 text-ui-caption text-app-text-light"><MapPin className="mt-0.5 size-3 shrink-0" aria-hidden="true" />{vendor.location}</p>}
      </div>
    </div>
    {vendor.description && <p className="mt-3 line-clamp-2 text-ui-caption text-app-text-light">{vendor.description}</p>}
    {!!vendor.products?.length && <ul aria-label={`Products from ${vendor.name}`} className="mt-3 grid grid-cols-3 gap-2">
      {vendor.products.map(product => <li key={product._id}>
        <Link to={productPath(product)} title={product.name} className="block overflow-hidden rounded-xl bg-app-cream">
          <img src={sizedImage(product.image, 200)} alt={product.name} width="96" height="96" loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
        </Link>
      </li>)}
    </ul>}
    <Link to={profile} aria-label={`View ${vendor.name}`} className="mt-auto inline-flex items-center gap-1.5 pt-4 text-ui-button font-semibold text-app-green underline-offset-4 hover:underline">
      View vendor <ArrowRight className="size-4" aria-hidden="true" />
    </Link>
  </article>;
}
