/**
 * Recently viewed (/recently-viewed): the products the customer opened last, newest first, as ordinary product cards with
 * today's price and stock (GET /api/home/recent). Feature: customer account; the home page shows the same list as a row
 * (components/landing/RecentlyViewed.tsx). Clear empties it (DELETE /api/home/recent). Loading, error with retry, and empty states.
 */
import { HistoryIcon } from "lucide-react";
import { useState } from "react";
import ProductCard from "../components/card/ProductCard";
import Loading from "../components/card/Loading";
import PageNote from "../components/common/PageNote";
import toast, { errorMessage } from "../components/toast/toast";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { useResource } from "../hooks/useResource";
import { clearRecent, loadRecent } from "../utils/recentlyViewed";
import "../components/wishlist/wishlist.css";

export default function RecentlyViewed() {
  const { user } = useCustomerAuth();
  const [clearing, setClearing] = useState(false);
  const list = useResource(user ? `recently-viewed:${user._id}` : null, () => loadRecent(true), user?._id ?? null);
  const products = list.data?.products ?? [];

  const clear = async () => {
    setClearing(true);
    try {
      await clearRecent(true);
      list.update(() => ({ products: [] }));
    } catch (failure) { toast.error(errorMessage(failure, "We couldn't clear the list. Try again.")); }
    finally { setClearing(false); }
  };

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-4">
        <h1 className="flex items-center gap-2 text-ui-page text-gray-800"><HistoryIcon className="size-7 text-app-orange" aria-hidden="true" />Recently viewed</h1>
        {products.length > 0 && <button type="button" onClick={() => void clear()} disabled={clearing}
          className="min-h-11 shrink-0 px-2 text-ui-button font-semibold text-app-green underline underline-offset-4 disabled:opacity-60">{clearing ? "Clearing…" : "Clear"}</button>}
      </div>
      {list.error && !list.data ? <PageNote alert icon={HistoryIcon} title="We couldn't load this list" text={list.error} action={{ label: "Try again", onClick: list.reload }} />
        : !list.data ? <Loading label="Loading the products you viewed" />
        : !products.length ? <PageNote icon={HistoryIcon} title="Nothing viewed yet" text="Products you open are kept here, so you can find them again." action={{ label: "Browse products", to: "/products" }} />
        : <ul className="wish-grid is-beside-menu">{products.map((product) => <li key={product._id}><ProductCard product={product} /></li>)}</ul>}
    </div>
  );
}
