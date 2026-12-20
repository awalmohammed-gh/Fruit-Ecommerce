/**
 * VendorProductsTab: the Products tab of the admin seller page (/admin/vendors/:vendorId?tab=products). Phase 15,
 * taken out of pages/admin/AdminVendorDetail.tsx. Module: pages/admin/components.
 *
 * The seller's listings in every state (live, waiting for review, changes requested, hidden, removed), 20 a page,
 * with price, stock, state and open reports; "Review" opens the listing's review panel on Vendors Products.
 * Props: vendorId (from the address), page and onPage (the page number lives in the address).
 * API: GET /api/admin/marketplace/listings?vendor=<id>&state=all. Shown only with a catalogue permission; the
 * server checks it again. Loading, error with Retry and empty states come from DataTable.
 */
import { Link } from "react-router-dom";
import { FlagIcon, PackageIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import Badge from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Pagination from "../../../components/admin/Pagination";
import Thumb from "../../../components/admin/Thumb";
import { marketplaceListingsApi, type MarketplaceListing } from "../../../frontApisRoute/marketplaceListings";
import { useResource } from "../../../hooks/useResource";
import { sizedImage } from "../../../utils/links";
import { listingState } from "../lib/listingState";
import { money, number } from "../lib/format";
import { listPricePrefix, unitText } from "../../../utils/sellingOptions";
import styles from "../AdminVendorDetail.module.css";

const PAGE = 20;

/** The seller's listings in every state. */
export default function VendorProductsTab({
  vendorId,
  page,
  onPage,
}: {
  vendorId: string;
  page: number;
  onPage: (page: number) => void;
}) {
  const listings = useResource(`vendor-listings:${vendorId}:${page}`, () =>
    marketplaceListingsApi.list({
      vendor: vendorId,
      state: "all",
      page,
      limit: PAGE,
    }),
    // Scoped to the seller: another seller's listings are never shown in this table.
    vendorId,
  );
  const columns: Column<MarketplaceListing>[] = [
    {
      key: "product",
      header: "Listing",
      primary: true,
      render: (row) => (
        <span className={styles.product}>
          <Thumb src={sizedImage(row.image, 88)} alt="" />
          <span>
            {row.name}
            <small>{unitText(row)}</small>
          </span>
        </span>
      ),
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      render: (row) => `${listPricePrefix(row)}${money(row.price)}`,
    },
    {
      key: "stock",
      header: "Stock",
      align: "right",
      render: (row) => number(row.stock),
    },
    {
      key: "state",
      header: "State",
      render: (row) => {
        const state = listingState(row);
        return <Badge tone={state.tone}>{state.label}</Badge>;
      },
    },
    {
      key: "reports",
      header: "Reports",
      align: "right",
      render: (row) =>
        row.openReports ? (
          <span className={styles.reported}>
            <FlagIcon aria-hidden="true" />
            {row.openReports}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "open",
      header: "",
      render: (row) => (
        <Link
          className={styles.textLink}
          to={`/admin/marketplace/products?vendor=${vendorId}&state=all&review=${row._id}`}
        >
          Review
        </Link>
      ),
    },
  ];
  return (
    <Panel
      flush
      title="Products"
      description="Every listing this seller has made, in any state. Open one to review it."
    >
      <DataTable
        label="Seller's listings"
        columns={columns}
        rows={listings.data?.products ?? null}
        rowKey={(row) => row._id}
        loading={listings.loading}
        error={listings.error}
        onRetry={listings.reload}
        rowTone={(row) =>
          row.moderationStatus === "removed" ? "danger" : undefined
        }
        empty={{
          icon: PackageIcon,
          title: "No listings yet",
          text: "Listings appear here once the seller adds them.",
        }}
      />
      {listings.data && (
        <Pagination
          page={page}
          totalPages={listings.data.pagination.totalPages}
          total={listings.data.pagination.total}
          pageSize={PAGE}
          noun="listings"
          onChange={onPage}
        />
      )}
    </Panel>
  );
}
