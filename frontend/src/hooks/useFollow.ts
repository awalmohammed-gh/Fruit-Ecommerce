/**
 * useFollow: following one store, for the Follow button and its notifications prompt. Module: following stores.
 * Used by components/product/SellerCard.tsx and components/vendor/StoreCover.tsx.
 *
 * Signed in: loads whether the customer follows the store (GET /api/follows/:slug) and follows or unfollows it
 * (PUT / DELETE). Signed out: the button sends the shopper to sign in and back to this page, and remembers the store
 * for that tab only (sessionStorage), so it is followed as soon as they are back.
 * After following, a customer who hasn't turned on "New products from stores you follow" is asked whether to (prompt
 * "ask"); turning it on saves that one switch (PATCH /api/auth/preferences) and shows "on".
 * @param slug the store's public address
 * @param followers the follower count from the store's profile, shown until the customer's own state has loaded
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { followsApi, type FollowState } from "../frontApisRoute/follows";
import { useResource } from "./useResource";
import toast, { errorMessage } from "../components/toast/toast";

/** The store a signed-out shopper pressed Follow on, followed once they are back from signing in. */
export const FOLLOW_AFTER_SIGN_IN = "greenfarm:follow-after-sign-in";

export type FollowPromptState = "ask" | "on" | null;

export function useFollow(slug: string, name: string, followers = 0) {
  const { user, updatePreferences } = useCustomerAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Scoped to this customer and store: another account's answer, or another store's, is never shown.
  const state = useResource<FollowState>(user ? `follow:${user._id}:${slug}` : null, () => followsApi.state(slug), user ? `${user._id}:${slug}` : null);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState<FollowPromptState>(null);
  const update = state.update;
  const wantsNotices = user?.preferences.notifications.followedStores === true;

  const change = useCallback(async (follow: boolean) => {
    setBusy(true);
    try {
      const next = await (follow ? followsApi.follow(slug) : followsApi.unfollow(slug));
      update(() => next);
      if (follow) setPrompt(wantsNotices ? null : "ask");
      else { setPrompt(null); toast.success(`You unfollowed ${name}`); }
    } catch (error) {
      toast.error(errorMessage(error, follow ? "We couldn't follow this store. Please try again." : "We couldn't unfollow this store. Please try again."));
    } finally { setBusy(false); }
  }, [slug, name, update, wantsNotices]);

  // Back from signing in: follow the store the shopper pressed Follow on.
  const loaded = state.data;
  useEffect(() => {
    if (!user || !loaded || busy) return;
    let pending: string | null = null;
    try { pending = sessionStorage.getItem(FOLLOW_AFTER_SIGN_IN); } catch { /* storage blocked: nothing waiting */ }
    if (pending !== slug) return;
    try { sessionStorage.removeItem(FOLLOW_AFTER_SIGN_IN); } catch { /* ignore */ }
    // A tick later, so the effect itself changes no state.
    if (!loaded.following) void Promise.resolve().then(() => change(true));
  }, [user, loaded, busy, slug, change]);

  const toggle = () => {
    if (busy) return;
    if (!user) {
      try { sessionStorage.setItem(FOLLOW_AFTER_SIGN_IN, slug); } catch { /* storage blocked: they press Follow again */ }
      navigate("/login", { state: { from: location.pathname + location.search + location.hash } });
      return;
    }
    if (!state.data) return;
    void change(!state.data.following);
  };

  const turnOnNotices = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await updatePreferences({ notifications: { ...user.preferences.notifications, followedStores: true } });
      setPrompt("on");
    } catch (error) {
      toast.error(errorMessage(error, "We couldn't turn on these notifications. Please try again."));
    } finally { setBusy(false); }
  };

  return {
    following: state.data?.following ?? false,
    followers: state.data?.followers ?? followers,
    /** True while the signed-in customer's state is loading. */
    loading: !!user && !state.data && !state.error,
    busy,
    toggle,
    prompt,
    dismissPrompt: () => setPrompt(null),
    turnOnNotices,
  };
}
