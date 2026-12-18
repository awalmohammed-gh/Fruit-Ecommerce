/** Marketplace seller preview using only the public business profile. */
import { MapPin, Store } from "lucide-react";
import { Link } from "react-router-dom";
import type { PublicVendor } from "../../frontApisRoute/vendors";
import { sizedImage, vendorPath } from "../../utils/links";
import { VerifiedVendor } from "./VendorLink";

export function VendorLogo({ vendor }: { vendor: PublicVendor }) {
  return <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-app-cream text-app-green">
    {vendor.logo ? <img src={sizedImage(vendor.logo, 160)} alt="" width="56" height="56" loading="lazy" className="size-full object-cover" />
      : <Store className="size-6" aria-hidden="true" />}
  </span>;
}

export default function VendorCard({ vendor }: { vendor: PublicVendor }) {
  return <Link to={vendorPath(vendor.slug)} className="flex h-full items-start gap-3 rounded-2xl border border-app-border bg-white p-4 text-app-green transition-colors hover:border-app-green/40">
    <VendorLogo vendor={vendor} />
    <span className="min-w-0">
      <span className="flex items-center gap-1.5 font-semibold"><span className="wrap-anywhere">{vendor.name}</span>{vendor.verified && <VerifiedVendor />}</span>
      {vendor.businessCategory && <span className="mt-1 block text-ui-caption text-app-text-light">{vendor.businessCategory}</span>}
      {vendor.location && <span className="mt-1 flex items-start gap-1 text-ui-caption text-app-text-light"><MapPin className="mt-0.5 size-3 shrink-0" aria-hidden="true" />{vendor.location}</span>}
    </span>
  </Link>;
}
