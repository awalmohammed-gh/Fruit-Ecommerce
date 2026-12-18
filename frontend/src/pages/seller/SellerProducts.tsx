/**
 * Seller products page (Phase 9), at /seller/:slug/products: the business's latest listings with their stock,
 * price and review state, and the form to add a listing.
 *
 * Module: pages/seller. Parent: SellerLayout, behind SellerGate (catalog:read). Child: SellerListingForm
 * (shown with catalog:write once the business can sell).
 * Hooks: useSellerWorkspace, useResource. API: GET /api/vendors/:slug/products (the form posts to the same path).
 * States: loading, error with retry, no listings yet.
 *
 * Security: the server returns only this business's listings and assigns the owner on create; any vendorId sent
 * from here would be ignored.
 */
import PageHeader from "../../components/admin/PageHeader";
import { useResource } from "../../hooks/useResource";
import { sellerApi } from "../../frontApisRoute/vendors";
import { money } from "../admin/lib/format";
import { SellerListingForm, sellerCard } from "./SellerForms";
import { sellerReady } from "./lib/navigation";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

/** The review state shoppers' visibility depends on, in words. */
function listingState(product: { publicationStatus?: string; moderationStatus?: string }) {
  if (product.publicationStatus === "draft") return "Draft";
  if (product.moderationStatus === "pending") return "Pending moderation";
  if (product.moderationStatus === "rejected") return "Moderation rejected";
  return "Approved";
}

export default function SellerProducts() {
  const { seller } = useSellerWorkspace();
  const products = useResource(`seller-products:${seller.slug}`, () => sellerApi.products(seller.slug));
  const canAdd = sellerReady(seller) && seller.permissions.includes("catalog:write");
  return (
    <div className={styles.page}>
      <PageHeader title="Products" description="Your listings in the GreenFarm store." />
      {canAdd && <div id="add-listing"><SellerListingForm slug={seller.slug} onSaved={products.reload} /></div>}
      <section className={`${sellerCard} space-y-3`}>
        <h2 className="text-xl font-semibold">Recent listings</h2>
        {products.loading ? <p role="status">Loading listings…</p> : products.error ? (
          <><p role="alert">{products.error}</p><button type="button" onClick={products.reload} className="underline">Try again</button></>
        ) : products.data?.products.length ? (
          <ul className="divide-y divide-app-border">
            {products.data.products.map(product => (
              <li key={product._id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{product.name}</span>
                <span>{product.stock} in stock · {money(product.price)}</span>
                <span>{listingState(product)}</span>
              </li>
            ))}
          </ul>
        ) : <p>No product listings yet.</p>}
      </section>
    </div>
  );
}
