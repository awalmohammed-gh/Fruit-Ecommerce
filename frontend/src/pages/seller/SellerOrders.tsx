/**
 * Seller orders page (Phase 9), at /seller/:slug/orders: this business's orders, newest first, 50 at a time, with
 * stage tabs (to confirm or pack, in progress, completed, cancelled) and the fulfilment actions the member's role
 * allows. Each order opens its own page with the items, progress and delivery area.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: orders:read; also open while suspended, read-only).
 * Children: PageHeader, Tabs, DataTable, OrderStatusBadge, Badge, SellerOrderActions.
 * State: pages (the cursor stack). Hooks: useSellerWorkspace, useSearchParams (?stage=), useResource.
 * API: GET /api/vendors/:slug/history?stage=&before= (the history route, which a suspended business can still read).
 * States: loading skeleton, error with retry, empty per stage, "older/newer orders" paging.
 *
 * Security: the server returns only this business's orders and no customer details; it checks orders:write and the
 * allowed status change on every action.
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeftIcon, ChevronRightIcon, EyeIcon, ShoppingBagIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Badge, { OrderStatusBadge } from "../../components/admin/Badge";
import { Tabs } from "../../components/admin/Filters";
import { Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useResource } from "../../hooks/useResource";
import { sellerLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { sellerApi, type SellerOrder } from "../../frontApisRoute/vendors";
import { date, money, plural } from "../admin/lib/format";
import SellerOrderActions from "./SellerOrderActions";
import { ORDER_STAGES, sellerStatusLabel, stageFromParam } from "./lib/orders";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

export default function SellerOrders() {
  const { seller, path } = useSellerWorkspace();
  const canUpdate = seller.status === "approved" && seller.permissions.includes("orders:write");
  const [params, setParams] = useSearchParams();
  const stage = stageFromParam(params.get("stage"));
  // Cursors of the pages already passed; empty on the first page. Reset whenever the stage changes.
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  const orders = useResource(`seller-orders:${seller.slug}:${stage}:${before ?? ""}`, () => sellerApi.history(seller.slug, before, stage));
  // New orders, and changes made by GreenFarm or a rider, show within seconds.
  useLiveChanges(sellerLive(seller.slug), "orders", orders.reload);
  const setStage = (value: string) => { setPages([]); setParams(value === "all" ? {} : { stage: value }, { replace: true }); };

  const columns: Column<SellerOrder>[] = [
    { key: "number", header: "Order", primary: true, render: order => <Link to={path(`orders/${order._id}`)} className={`${ui.cellPrimary} ${ui.mono}`} style={{ textDecoration: "none" }}>#{order.number}</Link> },
    { key: "date", header: "Placed", render: order => <span className={ui.num}>{date(order.createdAt, true)}</span> },
    {
      key: "items", header: "Items", render: order => (
        <div className={ui.cellStack}>
          <span>{plural(order.items.reduce((count, item) => count + item.quantity, 0), "item")}</span>
          <span className={ui.cellSecondary}>{order.items.map(item => `${item.quantity} × ${item.name}`).join(", ")}</span>
        </div>
      ),
    },
    { key: "status", header: "Status", render: order => <div className={ui.cellStack} style={{ alignItems: "flex-start", gap: 4 }}><OrderStatusBadge status={order.status} label={sellerStatusLabel(order.status)} />{order.fulfilment === "pickup" && <Badge tone="neutral" dot={false}>Customer pickup</Badge>}</div> },
    { key: "subtotal", header: "Products", align: "right", render: order => <strong className={ui.num}>{money(order.subtotal)}</strong> },
    {
      key: "actions", header: "", align: "right", render: order => (
        <div className={ui.actions}>
          {canUpdate && <SellerOrderActions slug={seller.slug} order={order} size="small" onChanged={orders.reload} />}
          <Link to={path(`orders/${order._id}`)} className={ui.iconButton} aria-label={`View order #${order.number}`} title="View"><EyeIcon aria-hidden="true" /></Link>
        </div>
      ),
    },
  ];
  const empty = stage === "needs-action" ? "Nothing waiting for you. New orders appear here to confirm and pack."
    : stage === "preorders" ? "No customer is waiting for a pre-order. They appear here until their goods arrive."
    : stage === "all" ? "Orders for your products will appear here." : "No orders at this stage.";

  return (
    <div className={styles.page}>
      <PageHeader title="Orders" description="Orders for your products. Confirm and pack them; a GreenFarm rider collects and delivers them." />
      {seller.status === "suspended" && <Notice tone="warning">This business is suspended. You can view your orders, and GreenFarm handles the ones in progress.</Notice>}
      <Tabs label="Order stage" value={stage} onChange={setStage} tabs={ORDER_STAGES} />
      <DataTable label="Orders" columns={columns} rows={orders.data?.orders ?? null} rowKey={order => order._id}
        loading={orders.loading} error={orders.error} onRetry={orders.reload}
        rowTone={order => (order.status === "Order Placed" ? "warning" : undefined)}
        empty={{ icon: ShoppingBagIcon, title: "No orders", text: empty }} />
      {(pages.length > 0 || orders.data?.nextCursor) && (
        <div className={ui.actions} style={{ justifyContent: "space-between" }}>
          <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={!pages.length || orders.loading}
            onClick={() => setPages(current => current.slice(0, -1))}><ChevronLeftIcon aria-hidden="true" /> Newer orders</button>
          <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={!orders.data?.nextCursor || orders.loading}
            onClick={() => setPages(current => [...current, orders.data!.nextCursor!])}>Older orders <ChevronRightIcon aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}
