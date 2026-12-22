/**
 * "Recently Viewed" on the home page (2026-12-22 redesign). Feature: storefront discovery.
 * Signed in: the customer's own list from their account (GET /api/home/recent); a list built before signing in is
 * sent to the account first, once. Guest: the IDs remembered in this browser (utils/recentlyViewed.ts), shown as
 * current cards from GET /api/home/products, so prices and stock are always today's. Hidden while empty.
 * Clear empties the list (the account's too, when signed in). Props: limit (cards in the row).
 */
import { useState } from "react";
import ProductShelf from "./ProductShelf";
import toast, { errorMessage } from "../toast/toast";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { homeApi } from "../../frontApisRoute/home";
import { clearRecent, mergeGuestList, readRecent, recentVersion } from "../../utils/recentlyViewed";

export default function RecentlyViewed({ limit }: { limit: number }) {
  const { user, loading } = useCustomerAuth();
  const [cleared, setCleared] = useState(0);
  if (loading) return null;
  const signedIn = !!user;
  const load = async () => {
    if (!signedIn) return homeApi.products(readRecent().map((entry) => entry.id));
    await mergeGuestList().catch(() => undefined); // the account's list still shows if this fails
    return homeApi.recent();
  };
  const clear = async () => {
    try { await clearRecent(signedIn); setCleared((count) => count + 1); } catch (failure) { toast.error(errorMessage(failure, "We couldn't clear the list. Try again.")); }
  };
  return (
    <ProductShelf id="recently-viewed" title="Recently Viewed" detail="Pick up where you left off." limit={limit} load={load}
      cacheKey={`recent:${user?._id ?? "guest"}:${recentVersion()}:${cleared}`}
      action={<button type="button" className="home-section-clear" onClick={() => { void clear(); }}>Clear</button>} />
  );
}
