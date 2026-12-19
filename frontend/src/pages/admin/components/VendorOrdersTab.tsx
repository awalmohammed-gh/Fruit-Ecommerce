/**
 * VendorOrdersTab: the vendor order table, the Orders tab of the admin seller page
 * (/admin/vendors/:vendorId?tab=orders). Phase 15, taken out of pages/admin/AdminVendorDetail.tsx.
 * Module: pages/admin/components.
 *
 * The seller's orders, newest first, 20 a page: number, date, customer, total with payment and status. An order
 * opens the usual admin order window (OrderDetailsModal).
 * Props: vendorId (from the address), page and onPage (the page number lives in the address).
 * API: GET /api/admin/orders?vendor=<id>. Shown only with an orders permission; the server checks it again and
 * records "platform-vendor-orders-viewed" in the seller's activity.
 */
import { useState } from "react";
import { ShoppingBagIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import { OrderStatusBadge, PaymentBadge } from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Pagination from "../../../components/admin/Pagination";
import { adminOrdersApi } from "../../../frontApisRoute/orders";
import type { Order } from "../../../types";
import { useResource } from "../../../hooks/useResource";
import { orderStatusLabel } from "../../../utils/delivery";
import OrderDetailsModal from "./OrderDetailsModal";
import { date, money } from "../lib/format";
import styles from "../AdminVendorDetail.module.css";

const PAGE = 20;

/** The seller's orders, each opening the usual order details. */
export default function VendorOrdersTab({
  vendorId,
  page,
  onPage,
}: {
  vendorId: string;
  page: number;
  onPage: (page: number) => void;
}) {
  const orders = useResource(`vendor-orders:${vendorId}:${page}`, () =>
    adminOrdersApi.list({ vendor: vendorId, page, limit: PAGE }),
    // Scoped to the seller: another seller's orders are never shown in this table.
    vendorId,
  );
  const [viewing, setViewing] = useState<Order | null>(null);
  const columns: Column<Order>[] = [
    {
      key: "number",
      header: "Order",
      primary: true,
      render: (row) => (
        <button
          type="button"
          className={styles.textLink}
          onClick={() => setViewing(row)}
        >
          #{row.number}
        </button>
      ),
    },
    { key: "date", header: "Placed", render: (row) => date(row.createdAt) },
    { key: "customer", header: "Customer", render: (row) => row.customer.name },
    {
      key: "total",
      header: "Total",
      align: "right",
      render: (row) => (
        <span className={styles.total}>
          {money(row.total)}
          <PaymentBadge paid={row.isPaid} />
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <OrderStatusBadge status={orderStatusLabel(row)} compact />
      ),
    },
  ];
  return (
    <Panel
      flush
      title="Orders"
      description="This seller's orders, newest first. Opening this list is recorded in the seller's activity."
    >
      <DataTable
        label="Seller's orders"
        columns={columns}
        rows={orders.data?.orders ?? null}
        rowKey={(row) => row._id}
        loading={orders.loading}
        error={orders.error}
        onRetry={orders.reload}
        empty={{
          icon: ShoppingBagIcon,
          title: "No orders yet",
          text: "Orders appear here once shoppers buy from this seller.",
        }}
      />
      {orders.data && (
        <Pagination
          page={page}
          totalPages={orders.data.pagination.totalPages}
          total={orders.data.pagination.total}
          pageSize={PAGE}
          noun="orders"
          onChange={onPage}
        />
      )}
      {viewing && (
        <OrderDetailsModal
          order={viewing}
          onClose={() => setViewing(null)}
          onChange={(next) => {
            setViewing(next);
            orders.reload();
          }}
        />
      )}
    </Panel>
  );
}
