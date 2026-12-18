/**
 * Seller orders page (Phase 9), at /seller/:slug/orders: this business's orders, newest first, 50 at a time,
 * with the fulfilment actions the member's role allows (confirm, mark packed, cancel before a rider is assigned).
 *
 * Module: pages/seller. Parent: SellerLayout, behind SellerGate (orders:read; also open while suspended).
 * Hooks: useSellerWorkspace, useResource, useState (the cursor stack, saving flag and action error).
 * API: GET /api/vendors/:slug/history?before= (the history route, which a suspended business can still read) and
 * PATCH /api/vendors/:slug/orders/:id/status. States: loading, error with retry, empty page.
 *
 * Security: the server returns only this business's orders, without customer contact details or the delivery
 * code, and checks orders:write and the allowed status change itself; the buttons only mirror those rules.
 */
import { useState } from "react";
import PageHeader from "../../components/admin/PageHeader";
import { errorMessage } from "../../components/toast/toast";
import { useResource } from "../../hooks/useResource";
import {
  sellerApi,
  type SellerOrderAction,
} from "../../frontApisRoute/vendors";
import { money } from "../admin/lib/format";
import { sellerCard } from "./SellerForms";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

export default function SellerOrders() {
  const { seller } = useSellerWorkspace();
  const slug = seller.slug;
  const canUpdate =
    seller.status === "approved" && seller.permissions.includes("orders:write");
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  const history = useResource(`seller-orders:${slug}:${before ?? ""}`, () =>
    sellerApi.history(slug, before),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  /** Applies one fulfilment action and reloads the page of orders. */
  async function change(id: string, status: SellerOrderAction) {
    if (saving) return;
    if (
      status === "Cancelled" &&
      !window.confirm("Cancel this order? Its stock will be returned.")
    )
      return;
    setSaving(true);
    setError("");
    try {
      await sellerApi.updateOrder(slug, id, status);
      history.reload();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to update the order"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Orders"
        description="Orders for your products. Confirm and pack them so a GreenFarm rider can collect them."
      />
      <section className={`${sellerCard} space-y-3`} aria-label="Order history">
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {history.loading ? (
          <p role="status">Loading orders…</p>
        ) : history.error ? (
          <>
            <p role="alert">{history.error}</p>
            <button
              type="button"
              onClick={history.reload}
              className="underline"
            >
              Try again
            </button>
          </>
        ) : history.data?.orders.length ? (
          <ul className="divide-y divide-app-border">
            {history.data.orders.map((order) => (
              <li key={order._id} className="py-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span>#{order.number}</span>
                  <span>{order.status}</span>
                  <span>{money(order.total)}</span>
                </div>
                <p className="mt-1 text-sm text-app-text-light">
                  {order.items
                    .map((item) => `${item.quantity} × ${item.name}`)
                    .join(", ")}
                </p>
                {canUpdate &&
                  ["Order Placed", "Confirmed", "Packed"].includes(
                    order.status,
                  ) && (
                    <div className="mt-2 flex flex-wrap gap-4">
                      {order.status === "Order Placed" && (
                        <button
                          type="button"
                          disabled={saving}
                          className="underline"
                          onClick={() => void change(order._id, "Confirmed")}
                        >
                          Confirm order
                        </button>
                      )}
                      {order.status === "Confirmed" && (
                        <button
                          type="button"
                          disabled={saving}
                          className="underline"
                          onClick={() => void change(order._id, "Packed")}
                        >
                          Mark packed
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={saving}
                        className="underline"
                        onClick={() => void change(order._id, "Cancelled")}
                      >
                        Cancel order
                      </button>
                    </div>
                  )}
              </li>
            ))}
          </ul>
        ) : (
          <p>This business has no orders on this page.</p>
        )}
        <div className="flex gap-4">
          {pages.length > 0 && (
            <button
              type="button"
              onClick={() => setPages((current) => current.slice(0, -1))}
              className="underline"
            >
              Previous orders
            </button>
          )}
          {!history.loading && !history.error && history.data?.nextCursor && (
            <button
              type="button"
              className="underline"
              onClick={() =>
                setPages((current) => [...current, history.data!.nextCursor!])
              }
            >
              Older orders
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
