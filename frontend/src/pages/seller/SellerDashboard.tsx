/** Seller status and approved workspace. Scoped child state resets when the account or business changes. */
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import {
  sellerApi,
  sellerStatusLabel,
  type Seller,
  type SellerOrderAction,
} from "../../frontApisRoute/vendors";
import { errorMessage } from "../../components/toast/toast";
import {
  SellerListingForm,
  SellerProfileForm,
  sellerButton,
  sellerCard,
} from "./SellerForms";

const money = new Intl.NumberFormat("en-GH", {
  style: "currency",
  currency: "GHS",
});

/** Shows only an already-authorized vendor's orders, including historical access after suspension. */
function OrderHistory({ slug, canUpdate, onChanged }: { slug: string; canUpdate: boolean; onChanged: () => void }) {
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  const history = useResource(`seller-orders:${slug}:${before ?? ""}`, () =>
    sellerApi.history(slug, before),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function change(id: string, status: SellerOrderAction) {
    if (saving) return;
    if (status === "Cancelled" && !window.confirm("Cancel this order? Its stock will be returned.")) return;
    setSaving(true);
    setError("");
    try {
      await sellerApi.updateOrder(slug, id, status);
      history.reload();
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to update the order"));
    } finally { setSaving(false); }
  }
  return (
    <section className={`${sellerCard} space-y-3`}>
      <h2 className="text-xl font-semibold">Order history</h2>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {history.loading ? (
        <p role="status">Loading orders…</p>
      ) : history.error ? (
        <>
          <p role="alert">{history.error}</p>
          <button type="button" onClick={history.reload} className="underline">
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
                <span>{money.format(order.total)}</span>
              </div>
              <p className="mt-1 text-sm text-app-text-light">
                {order.items.map(item => `${item.quantity} × ${item.name}`).join(", ")}
              </p>
              {canUpdate && ["Order Placed", "Confirmed", "Packed"].includes(order.status) && <div className="mt-2 flex flex-wrap gap-4">
                {order.status === "Order Placed" && <button type="button" disabled={saving} className="underline" onClick={() => void change(order._id, "Confirmed")}>Confirm order</button>}
                {order.status === "Confirmed" && <button type="button" disabled={saving} className="underline" onClick={() => void change(order._id, "Packed")}>Mark packed</button>}
                <button type="button" disabled={saving} className="underline" onClick={() => void change(order._id, "Cancelled")}>Cancel order</button>
              </div>}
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
  );
}

function SellerWorkspace({
  seller,
  reload,
}: {
  seller: Seller;
  reload: () => void;
}) {
  const ready =
    seller.status === "approved" &&
    seller.operationalStatus !== "paused" &&
    (!seller.selfService || !!seller.profileCompletedAt);
  const canReadProducts =
    seller.status === "approved" && seller.permissions.includes("catalog:read");
  const products = useResource(
    canReadProducts ? `seller-products:${seller.slug}` : null,
    () => sellerApi.products(seller.slug),
  );
  const canReadOrders =
    (seller.status === "approved" || seller.status === "suspended") &&
    seller.permissions.includes("orders:read");
  const canSeeAnalytics = seller.status === "approved" && seller.permissions.includes("analytics:read");
  const analytics = useResource(canSeeAnalytics ? `seller-analytics:${seller.slug}` : null, () => sellerApi.analytics(seller.slug));
  return (
    <div className="space-y-5">
      <section className={sellerCard}>
        <h2 className="text-xl font-semibold">{seller.name}</h2>
        <p className="mt-2 font-medium">
          {seller.status === "approved" && ready
            ? "Active seller"
            : sellerStatusLabel[seller.status]}
        </p>
        {seller.status === "pending" && (
          <p>
            GreenFarm is reviewing your application. Check back here for the
            decision.
          </p>
        )}
        {seller.status === "rejected" && (
          <p>
            {seller.reviewReason ||
              "Contact GreenFarm if you have questions about the decision."}
          </p>
        )}
        {seller.status === "suspended" && (
          <p>
            New listings and orders are paused. GreenFarm will handle orders
            already in progress. You can still view order history.
          </p>
        )}
        {seller.status === "approved" &&
          seller.operationalStatus === "paused" && (
            <p>Your business is paused. Existing orders remain visible.</p>
          )}
        {seller.status === "approved" &&
          seller.selfService &&
          !seller.profileCompletedAt && (
            <p>Complete the public profile below to start listing products.</p>
          )}
      </section>
      {seller.status === "approved" &&
        seller.permissions.includes("settings:write") && (
          <SellerProfileForm seller={seller} onSaved={reload} />
        )}
      {ready && seller.permissions.includes("catalog:write") && (
        <SellerListingForm slug={seller.slug} onSaved={products.reload} />
      )}
      {canReadProducts && (
        <section className={`${sellerCard} space-y-3`}>
          <h2 className="text-xl font-semibold">Recent listings</h2>
          {products.loading ? (
            <p role="status">Loading listings…</p>
          ) : products.error ? (
            <>
              <p role="alert">{products.error}</p>
              <button
                type="button"
                onClick={products.reload}
                className="underline"
              >
                Try again
              </button>
            </>
          ) : products.data?.products.length ? (
            <ul className="divide-y divide-app-border">
              {products.data.products.map((product) => (
                <li
                  key={product._id}
                  className="flex flex-wrap justify-between gap-2 py-2"
                >
                  <span>{product.name}</span>
                  <span>
                    {product.stock} in stock · {money.format(product.price)}
                  </span>
                  <span>
                    {product.publicationStatus === "draft"
                      ? "Draft"
                      : product.moderationStatus === "pending"
                        ? "Pending moderation"
                        : product.moderationStatus === "rejected"
                          ? "Moderation rejected"
                          : "Approved"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>No product listings yet.</p>
          )}
        </section>
      )}
      {canReadOrders && <OrderHistory slug={seller.slug}
        canUpdate={seller.status === "approved" && seller.permissions.includes("orders:write")} onChanged={analytics.reload} />}
      {canSeeAnalytics && <section className={`${sellerCard} space-y-2`}>
        <h2 className="text-xl font-semibold">Order totals</h2>
        {analytics.loading ? <p role="status">Loading totals…</p> : analytics.error ? <p role="alert">{analytics.error}</p> : analytics.data && (
          <p>{analytics.data.orders} orders · {analytics.data.delivered} delivered · {analytics.data.cancelled} cancelled · {money.format(analytics.data.paidProductSubtotal)} in paid product sales</p>
        )}
      </section>}
    </div>
  );
}

export default function SellerDashboard() {
  const { user } = useCustomerAuth();
  return user ? <SellerAccount key={user._id} userId={user._id} /> : null;
}

function SellerAccount({ userId }: { userId: string }) {
  const { slug } = useParams();
  const dashboard = useResource(`seller-dashboard:${userId}`, sellerApi.mine);
  const invitations = useResource(`seller-invitations:${userId}`, sellerApi.invitations);
  const [accepting, setAccepting] = useState(false);
  const [invitationError, setInvitationError] = useState("");
  const navigate = useNavigate();
  async function accept(id: string) {
    if (accepting) return;
    setAccepting(true);
    setInvitationError("");
    try {
      const invitation = await sellerApi.acceptInvitation(id);
      invitations.reload();
      dashboard.reload();
      navigate(`/seller/${invitation.slug}`);
    } catch (failure) {
      setInvitationError(errorMessage(failure, "Unable to accept the invitation"));
    } finally { setAccepting(false); }
  }
  const vendors = dashboard.data?.vendors ?? [];
  const seller = slug
    ? vendors.find((vendor) => vendor.slug === slug)
    : vendors.length === 1
      ? vendors[0]
      : undefined;
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:py-14">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Seller dashboard</h1>
        <div className="flex flex-wrap gap-4">
          {vendors.length > 1 && <Link to="/seller" className="underline">Your businesses</Link>}
          <button type="button" onClick={dashboard.reload} disabled={dashboard.loading} className="underline">Refresh status</button>
        </div>
      </div>
      {(!!invitations.data?.invitations.length || invitationError) && <section className={`${sellerCard} mb-5 space-y-2`}>
        <h2 className="text-xl font-semibold">Business invitations</h2>
        {invitationError && <p role="alert">{invitationError}</p>}
        {invitations.data?.invitations.map(invitation => <div key={invitation._id} className="flex flex-wrap items-center justify-between gap-2">
          <p>{invitation.vendor.name} · {invitation.role}</p>
          <button type="button" className={sellerButton} disabled={accepting} onClick={() => void accept(invitation._id)}>Accept invitation</button>
        </div>)}
      </section>}
      {dashboard.loading && !dashboard.data ? (
        <p role="status">Loading your businesses…</p>
      ) : dashboard.error ? (
        <>
          <p role="alert">{dashboard.error}</p>
          <button onClick={dashboard.reload} className="underline">
            Try again
          </button>
        </>
      ) : seller ? (
        <SellerWorkspace
          key={`${seller.slug}:${seller.status}`}
          seller={seller}
          reload={dashboard.reload}
        />
      ) : slug ? (
        <p>
          This business is unavailable for your account.{" "}
          <Link to="/seller" className="underline">
            View your businesses
          </Link>
        </p>
      ) : vendors.length ? (
        <ul className={`${sellerCard} space-y-3`}>
          {vendors.map((vendor) => (
            <li key={vendor.slug}>
              <Link className="underline" to={`/seller/${vendor.slug}`}>
                {vendor.name}
              </Link>{" "}
              · {sellerStatusLabel[vendor.status]}
            </li>
          ))}
        </ul>
      ) : (
        <section className={sellerCard}>
          <p className="mb-4">
            You have no seller applications or business memberships.
          </p>
          <Link className={sellerButton} to="/sell">
            Apply to sell
          </Link>
        </section>
      )}
    </div>
  );
}
