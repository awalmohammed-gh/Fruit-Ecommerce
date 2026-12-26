/**
 * Seller dashboard overview (Phase 9), at /seller/:slug/overview.
 *
 * Shows the business's state (under review, rejected, suspended, paused or profile incomplete) and, for an approved
 * business, its listing figures (total, live, awaiting review, drafts, low and out of stock), order figures (total,
 * needing action, in progress, completed, cancelled), gross sales, the latest orders and recent activity.
 * "Gross sales" is labelled as the product value before fees: what the seller receives is on SellerEarnings.
 * Seller Center Phase C: a rejected self-service application links to /sell/apply to update and resubmit it.
 * Phase D: a pending one links to the application status page (/sell/status).
 * A business that can sell starts with GreenFarm's promotional flyer for boosts (FlyerSpot.tsx), below the notices, then the
 * tasks sellers come for (QuickTasks.tsx) and its figures. The flyer and the running boosts share one request, repeated every 5 minutes while the page is in view, so a flyer
 * that GreenFarm switched off also leaves a page that stays open.
 * Then the money (earnings/OverviewWithdrawal.tsx) for members who may see earnings: "Withdraw cash", and a card with
 * what is on its way, the last payout and where the money goes.
 * Seller onboarding redesign: a ready business also sees the optional getting-started checklist (GettingStarted.tsx).
 * Below the figures, "Needs Your Attention" (components/dashboard/ActionCenter.tsx): orders to confirm, being packed and
 * recently packed, late pre-orders and stock to restock, by the member's permissions (GET /api/vendors/:slug/attention).
 * Then the boosts that are running (BoostPromo.tsx).
 * Then "How shoppers see your store": the seller score, followers and the three scores with tips for any low one
 * (components/vendor/SellerScores.tsx), from the overview's standing.
 *
 * Module: pages/seller. Parent: SellerLayout (reads the business from useSellerWorkspace). Children: the shared
 * admin components PageHeader, StatCard, MiniStat, Panel, DataTable, OrderStatusBadge, Notice and States.
 * Hooks: useSellerWorkspace, useResource. API: GET /api/vendors/:slug/overview (approved businesses only).
 * States: skeleton values while loading, an error with retry, empty tables, and no request at all for a business
 * that is not approved (the server would refuse it). Sections the member's role doesn't include are left out:
 * the server returns null for them. Not reusable elsewhere.
 *
 * Security: display only. The server scopes every figure to this business and the member's permissions; recent
 * orders carry no customer details.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRightIcon,
  BanknoteIcon,
  CircleCheckIcon,
  ClipboardListIcon,
  PackageIcon,
  ShoppingBagIcon,
} from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import StatCard, {
  MiniStat,
  MiniStatRow,
} from "../../components/admin/StatCard";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import { OrderStatusBadge } from "../../components/admin/Badge";
import { EmptyState, ErrorState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import pages from "../admin/pages.module.css";
import { useResource } from "../../hooks/useResource";
import { sellerLive, useLiveChanges } from "../../hooks/useLiveChanges";
import {
  sellerApi,
  type Seller,
  type SellerOverview as Overview,
} from "../../frontApisRoute/vendors";
import { date, money, number, plural, relativeDate } from "../admin/lib/format";
import { activityText } from "./lib/activity";
import { sellerReady } from "./lib/navigation";
import { sellerStatusLabel } from "./lib/orders";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import GettingStarted from "./GettingStarted";
import QuickTasks from "./QuickTasks";
import BoostPromo from "./BoostPromo";
import FlyerSpot from "./FlyerSpot";
import { boostsApi } from "../../frontApisRoute/boosts";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";
import OverviewWithdrawal from "./earnings/OverviewWithdrawal";
import ActionCenter from "../../components/dashboard/ActionCenter";
import SellerScores from "../../components/vendor/SellerScores";
import { followersText } from "../../utils/sellerStanding";
import { vendorPath } from "../../utils/links";
import styles from "./SellerOverview.module.css";

const BOOSTS_EVERY_MS = 5 * 60_000;
type RecentOrder = NonNullable<Overview["recentOrders"]>[number];

/** What a pending, rejected, suspended, paused or incomplete business needs to know first. Null when selling normally. */
function StatusNotice({
  seller,
  profilePath,
}: {
  seller: Seller;
  profilePath: string;
}) {
  if (seller.status === "pending")
    return (
      <Notice tone="info">
        GreenFarm is reviewing your application. We'll send you a notification
        and an email with the decision.{" "}
        <Link to="/sell/status">See your application status</Link>
      </Notice>
    );
  if (seller.status === "rejected")
    return (
      <Notice tone="error">
        {seller.reviewReason ||
          "Your application was not approved. Contact GreenFarm if you have questions about the decision."}{" "}
        {seller.selfService && <Link to="/sell/apply">Update and resubmit your application</Link>}
      </Notice>
    );
  if (seller.status === "suspended")
    return (
      <Notice tone="warning">
        This business is suspended. New listings and orders are paused, and
        GreenFarm will handle orders already in progress. You can still view
        your order history.
      </Notice>
    );
  if (seller.operationalStatus === "paused")
    return (
      <Notice tone="warning">
        Your business is paused, so your listings are hidden from shoppers.
        Existing orders stay visible.
      </Notice>
    );
  if (!sellerReady(seller))
    return (
      <Notice tone="info">
        Complete your <Link to={profilePath}>business profile</Link> to start
        listing products.
      </Notice>
    );
  return null;
}

export default function SellerOverview() {
  const { seller, path } = useSellerWorkspace();
  const approved = seller.status === "approved";
  const overview = useResource(
    approved ? `seller-overview:${seller.slug}` : null,
    () => sellerApi.overview(seller.slug),
  );
  // A new or changed order, listing or stock updates the figures, Recent orders and Needs Your Attention within seconds.
  const [round, setRound] = useState(0);
  useLiveChanges(approved ? sellerLive(seller.slug) : null, [
    ...(seller.permissions.includes("orders:read") ? ["orders" as const] : []),
    ...(seller.permissions.includes("catalog:read") ? ["products" as const] : []),
  ], () => {
    overview.reload();
    setRound((value) => value + 1);
  });
  const data = overview.data;
  const seesBoosts = sellerReady(seller) && seller.permissions.includes("catalog:read");
  const boosts = useResource(seesBoosts ? `seller-boost-summary:${seller.slug}` : null, () => boostsApi.summary(seller.slug), seller.slug);
  useVisiblePolling(boosts.reload, BOOSTS_EVERY_MS, seesBoosts);
  const loadingValue = (
    <span
      className={ui.skeletonCell}
      style={{ width: 80, height: 26 }}
      aria-label="Loading"
    />
  );

  const orderColumns: Column<RecentOrder>[] = [
    {
      key: "number",
      header: "Order",
      primary: true,
      render: (order) => <span className={ui.mono}>#{order.number}</span>,
    },
    {
      key: "date",
      header: "Placed",
      render: (order) => (
        <span className={ui.num}>{date(order.createdAt)}</span>
      ),
    },
    {
      key: "items",
      header: "Items",
      render: (order) => plural(order.itemCount, "item"),
    },
    {
      key: "status",
      header: "Status",
      render: (order) => <OrderStatusBadge status={order.status} label={sellerStatusLabel(order.status)} />,
    },
    {
      key: "subtotal",
      header: "Products",
      align: "right",
      render: (order) => (
        <strong className={ui.num}>{money(order.subtotal)}</strong>
      ),
    },
  ];

  return (
    <div className={styles.home}>
      <PageHeader
        title="Home"
        description={`How ${seller.name} is doing today.`}
      />
      <StatusNotice seller={seller} profilePath={path("profile")} />
      {/* Not shown when the last answer failed: whether it is still switched on is then unknown. */}
      {seesBoosts && <FlyerSpot key={seller.slug} slug={seller.slug} flyer={boosts.error ? null : boosts.data?.flyer ?? null} loading={boosts.loading} path={path} />}
      {sellerReady(seller) && (
        <QuickTasks seller={seller} path={path} toPack={data?.orders ? data.orders.needsAction : null} />
      )}
      {approved && seller.permissions.includes("earnings:read") && (
        <OverviewWithdrawal slug={seller.slug} round={round} earningsPath={path("earnings")} />
      )}
      {approved && sellerReady(seller) && (
        <GettingStarted seller={seller} productCount={data?.products ? data.products.total : null} path={path} />
      )}

      {!approved ? (
        seller.status === "suspended" &&
        seller.permissions.includes("orders:read") ? (
          <EmptyState
            icon={ShoppingBagIcon}
            title="Your order history is still available"
            action={
              <Link
                to={path("orders")}
                className={`${ui.button} ${ui.secondary}`}
              >
                View order history
              </Link>
            }
          />
        ) : null
      ) : overview.error && !data ? (
        <ErrorState message={overview.error} onRetry={overview.reload} />
      ) : (
        <>
          <section className={`${ui.statGrid} ${styles.stats}`} aria-label="Key figures">
            {(!data || data.products) && (
              <StatCard
                label="Products"
                icon={PackageIcon}
                to={path("products")}
                value={
                  data?.products ? number(data.products.total) : loadingValue
                }
                note={
                  data?.products
                    ? `${number(data.products.drafts)} draft${data.products.drafts === 1 ? "" : "s"}`
                    : undefined
                }
              />
            )}
            {(!data || data.products) && (
              <StatCard
                label="Active products"
                icon={CircleCheckIcon}
                to={path("products")}
                value={
                  data?.products ? number(data.products.active) : loadingValue
                }
                note="Live in the GreenFarm store"
              />
            )}
            {(!data || data.orders) && (
              <StatCard
                label="Orders"
                icon={ShoppingBagIcon}
                to={path("orders")}
                value={data?.orders ? number(data.orders.total) : loadingValue}
                note={
                  data?.orders
                    ? `${number(data.orders.open)} in progress`
                    : undefined
                }
              />
            )}
            {(!data || data.sales) && (
              <StatCard
                label="Gross sales"
                icon={BanknoteIcon}
                to={data?.sales ? path("analytics") : undefined}
                value={
                  data?.sales ? money(data.sales.grossSales) : loadingValue
                }
                note="Before GreenFarm's part"
              />
            )}
          </section>

          <ActionCenter cacheKey={`seller-attention:${seller.slug}:${round}`} load={(status, limit) => sellerApi.attention(seller.slug, status, limit)}
            scope={seller.slug} base={`/seller/${encodeURIComponent(seller.slug)}`} unreadTo={path("notifications")}
            description={`What ${seller.name} needs to do, newest first, with anything late or sold out on top.`} />

          {seesBoosts && boosts.data && <BoostPromo key={seller.slug} data={boosts.data} path={path} />}

          {/* Following and seller scores: what shoppers see on the store's pages, with tips for any low score. */}
          {data?.standing && (
            <Panel
              className={`${styles.card} ${styles.scores}`}
              title="How shoppers see your store"
              description={`${data.standing.sellerScore != null ? `${data.standing.sellerScore}% seller score` : "New seller"} · ${followersText(data.standing.followers)}`}
              actions={
                <Link to={vendorPath(seller.slug)} className={pages.textLink}>
                  View your store <ArrowRightIcon aria-hidden="true" />
                </Link>
              }
            >
              <SellerScores standing={data.standing} tips />
            </Panel>
          )}

          <div className={styles.pair}>
            {(!data || data.products) && (
              <Panel
                flush
                className={`${styles.card} ${styles.figures}`}
                title="Listings"
                description={
                  data?.products
                    ? `Low stock means fewer than ${number(data.products.lowStockBelow)} units`
                    : "Your catalogue at a glance"
                }
                actions={
                  <Link to={path("products")} className={pages.textLink}>
                    All products <ArrowRightIcon aria-hidden="true" />
                  </Link>
                }
              >
                <MiniStatRow>
                  <MiniStat
                    dot="info"
                    label="Awaiting review"
                    value={
                      data?.products
                        ? number(data.products.awaitingReview)
                        : "–"
                    }
                    note="GreenFarm checks new and edited listings"
                    to={`${path("products")}?listing=review`}
                  />
                  <MiniStat
                    dot="warning"
                    label="Low stock"
                    value={
                      data?.products ? number(data.products.lowStock) : "–"
                    }
                    note="Restock soon"
                    to={`${path("inventory")}?stock=low`}
                  />
                  <MiniStat
                    dot="danger"
                    label="Out of stock"
                    value={
                      data?.products ? number(data.products.outOfStock) : "–"
                    }
                    note="Can't be ordered"
                    to={`${path("inventory")}?stock=out`}
                  />
                </MiniStatRow>
              </Panel>
            )}
            {(!data || data.orders) && (
              <Panel
                flush
                className={`${styles.card} ${styles.figures}`}
                title="Orders"
                description="By fulfilment stage"
                actions={
                  <Link to={path("orders")} className={pages.textLink}>
                    All orders <ArrowRightIcon aria-hidden="true" />
                  </Link>
                }
              >
                <MiniStatRow>
                  <MiniStat
                    dot="warning"
                    label="Pending"
                    value={data?.orders ? number(data.orders.needsAction) : "–"}
                    note="To confirm or pack"
                  />
                  {!!data?.orders?.preorders && (
                    <MiniStat
                      dot="info"
                      label="Pre-orders"
                      value={number(data.orders.preorders)}
                      note="Waiting for goods"
                      to={path("preorders")}
                    />
                  )}
                  <MiniStat
                    dot="success"
                    label="Completed"
                    value={data?.orders ? number(data.orders.completed) : "–"}
                    note="Delivered"
                  />
                  <MiniStat
                    dot="danger"
                    label="Cancelled"
                    value={data?.orders ? number(data.orders.cancelled) : "–"}
                    note="Not fulfilled"
                  />
                </MiniStatRow>
              </Panel>
            )}
          </div>

          {/* Full width: the orders table needs the room for its five columns. */}
          {(!data || data.recentOrders) && (
            <Panel
              flush
              className={styles.card}
              title="Recent orders"
              description="The latest orders for your products"
              actions={
                <Link to={path("orders")} className={pages.textLink}>
                  View all <ArrowRightIcon aria-hidden="true" />
                </Link>
              }
            >
              <DataTable
                label="Recent orders"
                className={`${ui.compactTable} ${styles.orders}`}
                stack={false}
                columns={orderColumns}
                rows={data?.recentOrders ?? null}
                rowKey={(order) => order._id}
                loading={overview.loading}
                error={overview.error}
                onRetry={overview.reload}
                skeletonRows={4}
                empty={{
                  icon: ShoppingBagIcon,
                  title: "No orders yet",
                  text: "Orders for your products will appear here.",
                }}
              />
            </Panel>
          )}
          {(!data || data.activity) && (
            <Panel
              flush
              className={styles.card}
              title="Recent activity"
              description="Changes to your business and listings"
            >
              {!data?.activity ? (
                <div style={{ padding: 20 }}>
                  <span className={ui.skeletonCell} />
                </div>
              ) : data.activity.length ? (
                <ul className={styles.activity}>
                  {data.activity.map((event) => (
                    <li key={event._id}>
                      <span>{activityText(event)}</span>
                      <time dateTime={event.createdAt} title={date(event.createdAt, true)}>{relativeDate(event.createdAt)}</time>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={ClipboardListIcon}
                  title="No activity yet"
                  text="Changes to your listings and orders will be recorded here."
                />
              )}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
