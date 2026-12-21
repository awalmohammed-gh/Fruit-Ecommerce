/**
 * Seller pre-orders page, at /seller/:slug/preorders: what is on pre-order, the customers waiting, recording goods that
 * came and changing an expected date. Seller notices about pre-orders link here.
 *
 * Module: pages/seller, pre-orders. Parent: SellerLayout (SellerGate: orders:read).
 * Child: components/admin/PreorderBoard.tsx, which loads GET /api/vendors/:slug/preorders and saves the changes.
 * Hooks: useSellerWorkspace. Recording goods and changing a date need both the listings and the orders permission,
 * because they change the stock and confirm orders; the server checks both again and scopes everything to this business.
 */
import { useMemo } from "react";
import PageHeader from "../../components/admin/PageHeader";
import PreorderBoard from "../../components/admin/PreorderBoard";
import { Notice } from "../../components/admin/States";
import { sellerPreorders } from "../../frontApisRoute/preorders";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import { sellerLive } from "../../hooks/useLiveChanges";
import styles from "./SellerLayout.module.css";

export default function SellerPreorders() {
  const { seller, path } = useSellerWorkspace();
  const client = useMemo(() => sellerPreorders(seller.slug), [seller.slug]);
  const canWrite = ["catalog:write", "orders:write"].every(permission => seller.permissions.includes(permission));
  return (
    <div className={styles.page}>
      <PageHeader title="Pre-orders" description="Goods customers ordered before you have them. Record them when they arrive, and the orders are confirmed for you to pack." />
      {!canWrite && <Notice tone="info">You can see pre-orders. Recording goods and changing dates needs permission to change both listings and orders; ask the business owner.</Notice>}
      <PreorderBoard name={`seller:${seller.slug}`} client={client} canWrite={canWrite} live={seller.status === "approved" ? sellerLive(seller.slug) : null}
        productLink={id => path(`products/${id}`)} orderLink={order => path(`orders/${order._id}`)} />
    </div>
  );
}
