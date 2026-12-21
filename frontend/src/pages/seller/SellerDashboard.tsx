/**
 * Seller home at /seller (inside the Seller Center layout since Seller Center Phase A): the businesses the signed-in user belongs to, pending
 * invitations to join one, and a link to apply when there are none. Each business opens its workspace at
 * /seller/:slug (SellerLayout, Phase 9). With exactly one business and no invitations it goes straight there.
 * Seller Center Phase D: a business still under review or turned down opens the application status page
 * (/sell/status) instead of the workspace, which has nothing to do yet.
 *
 * Module: pages/seller. Route: App.tsx, inside CustomerRoute. State: accepting, invitationError.
 * Hooks: useCustomerAuth, useResource (memberships and invitations), useNavigate.
 * API: GET /api/vendors/mine, GET /api/vendors/invitations, POST /api/vendors/invitations/:id/accept.
 * States: loading, error with retry, no businesses (apply link). Keyed by user, so nothing carries across accounts.
 *
 * Security: the server lists only the user's own memberships and invitations, and checks an invitation belongs to
 * the user before accepting it.
 */
import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import { memberLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { sellerApi, sellerStatusLabel } from "../../frontApisRoute/vendors";
import { errorMessage } from "../../components/toast/toast";
import { sellerButton, sellerCard } from "./SellerForms";

/** Under review or turned down: the application status page has what the seller needs. */
const inReview = (status: string) => status === "pending" || status === "rejected";

export default function SellerDashboard() {
  const { user } = useCustomerAuth();
  return user ? <SellerAccount key={user._id} userId={user._id} /> : null;
}

/** Props: userId (keys the cached requests to the account). */
function SellerAccount({ userId }: { userId: string }) {
  // Scoped to the signed-in user: another account's businesses and invitations are never shown.
  const dashboard = useResource(`seller-dashboard:${userId}`, sellerApi.mine, userId);
  // A business approved, suspended or added for this account shows within 30 s.
  useLiveChanges(memberLive(userId), "business", dashboard.reload);
  const invitations = useResource(`seller-invitations:${userId}`, sellerApi.invitations, userId);
  const [accepting, setAccepting] = useState(false);
  const [invitationError, setInvitationError] = useState("");
  const navigate = useNavigate();

  /** Accepts an invitation and opens that business's workspace. */
  async function accept(id: string) {
    if (accepting) return;
    setAccepting(true);
    setInvitationError("");
    try {
      const invitation = await sellerApi.acceptInvitation(id);
      invitations.reload();
      dashboard.reload();
      navigate(`/seller/${encodeURIComponent(invitation.slug)}/overview`);
    } catch (failure) {
      setInvitationError(errorMessage(failure, "Unable to accept the invitation"));
    } finally { setAccepting(false); }
  }

  const vendors = dashboard.data?.vendors ?? [];
  const pendingInvitations = invitations.data?.invitations ?? [];
  // One business and nothing to accept: open its workspace directly, as the single-business page used to.
  if (vendors.length === 1 && invitations.data && !pendingInvitations.length && !invitationError)
    return <Navigate to={inReview(vendors[0]!.status) ? "/sell/status" : `/seller/${encodeURIComponent(vendors[0]!.slug)}/overview`} replace />;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:py-14">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Your businesses</h1>
        <button type="button" onClick={dashboard.reload} disabled={dashboard.loading} className="underline">Refresh status</button>
      </div>
      {(!!pendingInvitations.length || invitationError) && <section className={`${sellerCard} mb-5 space-y-2`}>
        <h2 className="text-xl font-semibold">Business invitations</h2>
        {invitationError && <p role="alert">{invitationError}</p>}
        {pendingInvitations.map(invitation => <div key={invitation._id} className="flex flex-wrap items-center justify-between gap-2">
          <p>{invitation.vendor.name} · {invitation.role}</p>
          <button type="button" className={sellerButton} disabled={accepting} onClick={() => void accept(invitation._id)}>Accept invitation</button>
        </div>)}
      </section>}
      {dashboard.loading && !dashboard.data ? (
        <p role="status">Loading your businesses…</p>
      ) : dashboard.error ? (
        <>
          <p role="alert">{dashboard.error}</p>
          <button type="button" onClick={dashboard.reload} className="underline">Try again</button>
        </>
      ) : vendors.length ? (
        <ul className={`${sellerCard} space-y-3`}>
          {vendors.map(vendor => (
            <li key={vendor.slug}>
              <Link className="underline" to={inReview(vendor.status) ? "/sell/status" : `/seller/${encodeURIComponent(vendor.slug)}/overview`}>{vendor.name}</Link>{" "}
              · {sellerStatusLabel[vendor.status]}
            </li>
          ))}
        </ul>
      ) : (
        <section className={sellerCard}>
          <p className="mb-4">You have no seller applications or business memberships.</p>
          <Link className={sellerButton} to="/sell/apply">Apply to sell</Link>
        </section>
      )}
    </div>
  );
}
