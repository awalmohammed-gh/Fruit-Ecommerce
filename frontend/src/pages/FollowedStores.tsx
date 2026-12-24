/**
 * Stores you follow (/following). Feature: following stores. Shown inside the customer account (CustomerAccountLayout).
 * Lists the stores the signed-in customer follows that the shop still shows, newest followed first
 * (GET /api/follows), each with its follower count, a link to the store and Unfollow (DELETE /api/follows/:slug).
 * While "New products from stores you follow" is off, a note offers to turn it on (PATCH /api/auth/preferences).
 * Loading, error with retry and empty states. The server only ever returns this customer's own list.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BellRing, HeartIcon, Loader2, MapPin, Store } from "lucide-react";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { followsApi } from "../frontApisRoute/follows";
import { useResource } from "../hooks/useResource";
import { VendorLogo } from "../components/common/VendorCard";
import { VerifiedVendor } from "../components/common/VendorLink";
import toast, { errorMessage } from "../components/toast/toast";
import { followersText } from "../utils/sellerStanding";
import { vendorPath } from "../utils/links";

export default function FollowedStores() {
  const { user, updatePreferences } = useCustomerAuth();
  const list = useResource(user ? `followed-stores:${user._id}` : null, () => followsApi.list(), user?._id ?? null);
  const [leaving, setLeaving] = useState("");
  const [turningOn, setTurningOn] = useState(false);
  const stores = list.data?.stores ?? [];
  const noticesOn = user?.preferences.notifications.followedStores === true;

  const unfollow = async (slug: string, name: string) => {
    setLeaving(slug);
    try {
      await followsApi.unfollow(slug);
      list.update((data) => ({ stores: data.stores.filter((store) => store.slug !== slug) }));
      toast.success(`You unfollowed ${name}`);
    } catch (error) {
      toast.error(errorMessage(error, "We couldn't unfollow this store. Please try again."));
    } finally { setLeaving(""); }
  };
  const turnOn = async () => {
    if (!user) return;
    setTurningOn(true);
    try {
      await updatePreferences({ notifications: { ...user.preferences.notifications, followedStores: true } });
      toast.success("You'll get a notification when these stores add new products.");
    } catch (error) {
      toast.error(errorMessage(error, "We couldn't turn on these notifications. Please try again."));
    } finally { setTurningOn(false); }
  };

  return (
    <div className="bg-app-cream">
      <div className="mb-6">
        <h1 className="text-ui-page text-gray-800 flex items-center gap-2"><HeartIcon className="size-7 text-app-orange" aria-hidden="true" />Stores you follow</h1>
        <p className="text-ui-body text-app-text-light mt-1">The stores you follow, and their new products in your notifications if you like.</p>
      </div>

      {!noticesOn && stores.length > 0 && (
        <div className="mb-5 flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-green-200 bg-green-50 p-4" role="note">
          <BellRing className="size-5 shrink-0 text-app-green" aria-hidden="true" />
          <p className="text-ui-body text-gray-800 flex-1">Notifications for new products from these stores are off.</p>
          <button type="button" onClick={() => void turnOn()} disabled={turningOn}
            className="min-h-11 rounded-full bg-app-green px-5 text-ui-button font-semibold text-white hover:bg-green-800 disabled:opacity-60">
            {turningOn ? "Turning on…" : "Turn on"}
          </button>
        </div>
      )}

      {list.error && !list.data ? (
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-center" role="alert">
          <p className="text-ui-body text-gray-800">{list.error}</p>
          <button type="button" onClick={list.reload} className="mt-3 min-h-11 rounded-full border border-app-green px-5 text-ui-button font-semibold text-app-green">Try again</button>
        </div>
      ) : !list.data ? (
        <div role="status" className="py-16 text-center text-app-green"><Loader2 className="mx-auto size-7 animate-spin" aria-hidden="true" /><span className="sr-only">Loading the stores you follow</span></div>
      ) : !stores.length ? (
        <div className="rounded-2xl border border-app-border/50 bg-white p-8 text-center">
          <Store className="mx-auto size-10 text-app-green" aria-hidden="true" />
          <h2 className="mt-3 text-ui-card font-bold text-gray-800">You don't follow any stores yet</h2>
          <p className="mt-1 text-ui-body text-app-text-light">Press Follow on a store's page or a product's "Sold by" card to see it here.</p>
          <Link to="/vendors" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-app-green px-5 text-ui-button font-semibold text-white hover:bg-green-800">
            Browse stores <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {stores.map((store) => (
            <li key={store.slug} className="flex flex-col gap-3 rounded-2xl border border-app-border/50 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-3 min-w-0">
                <VendorLogo vendor={store} />
                <div className="min-w-0">
                  <p className="flex items-center gap-1 text-ui-card font-bold text-app-green">
                    <span className="truncate">{store.name}</span>{(store.verified || store.official) && <VerifiedVendor />}
                  </p>
                  {store.location && <p className="flex items-center gap-1 text-ui-caption text-app-text-light"><MapPin className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{store.location}</span></p>}
                  <p className="text-ui-caption text-app-text-light">{followersText(store.followers)}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Link to={vendorPath(store.slug)} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-app-green px-4 text-ui-button font-semibold text-white hover:bg-green-800">
                  Visit store <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <button type="button" onClick={() => void unfollow(store.slug, store.name)} disabled={leaving === store.slug}
                  aria-label={`Unfollow ${store.name}`}
                  className="min-h-11 rounded-full border border-gray-300 bg-white px-4 text-ui-button font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-60">
                  {leaving === store.slug ? "Unfollowing…" : "Unfollow"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
