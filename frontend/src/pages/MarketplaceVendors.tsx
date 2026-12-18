/**
 * Route page for /vendors and /vendors/:vendorSlug. Feature: marketplace vendor discovery.
 * Shows the directory (VendorDirectory) or one seller's shop (VendorStore, keyed by slug so a new shop starts
 * fresh). The slug is only a lookup key: the server decides whether that seller is public.
 */
import { useParams } from "react-router-dom";
import VendorDirectory from "./VendorDirectory";
import VendorStore from "./VendorStore";

export default function MarketplaceVendors() {
  const { vendorSlug } = useParams();
  return vendorSlug ? <VendorStore key={vendorSlug} slug={vendorSlug} /> : <VendorDirectory />;
}
