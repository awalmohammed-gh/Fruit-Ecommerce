/** Consistent seller attribution on marketplace cards and on product details. */
import { BadgeCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { vendorPath } from "../../utils/links";

export function VerifiedVendor() {
  return <span title="Verified vendor" className="inline-flex shrink-0 items-center text-app-green">
    <BadgeCheck className="size-4" aria-hidden="true" /><span className="sr-only">Verified vendor</span>
  </span>;
}

export default function VendorLink({ seller }: { seller: { name: string; slug: string; verified?: boolean } }) {
  return <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-ui-caption text-app-text-light">
    <Link className="truncate underline-offset-2 hover:text-app-green hover:underline focus-visible:underline" to={vendorPath(seller.slug)}>{seller.name}</Link>
    {seller.verified && <VerifiedVendor />}
  </span>;
}
