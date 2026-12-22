/**
 * Your wishlist (/wishlist): the products the customer saved, newest first, as ordinary product cards with today's
 * price and stock (GET /api/wishlist/products). Feature: wishlist. The heart on a card removes it at once.
 * Signed out: an invitation to sign in (and back here). Loading, error with retry, and empty states.
 */
import { HeartIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import ProductCard from "../components/card/ProductCard";
import Loading from "../components/card/Loading";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { useWishlist } from "../context/WishlistContext";
import { wishlistApi } from "../frontApisRoute/wishlist";
import { useResource } from "../hooks/useResource";
import "../components/wishlist/wishlist.css";

const button = "mt-5 inline-flex min-h-11 items-center rounded-full bg-app-green px-6 text-ui-button font-semibold text-white hover:bg-app-green-light";

function Note({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-app-border bg-white px-6 py-14 text-center">
      <HeartIcon className="mx-auto size-10 text-app-orange-dark" aria-hidden="true" />
      <h2 className="mt-4 text-ui-section font-semibold text-app-green">{title}</h2>
      <p className="mt-2 text-ui-body text-app-text-light">{text}</p>
      {children}
    </section>
  );
}

export default function Wishlist() {
  const { user, loading } = useCustomerAuth();
  const { has } = useWishlist();
  const list = useResource(user ? `wishlist-products:${user._id}` : null, wishlistApi.products, user?._id ?? null);
  const products = list.data?.products.filter((product) => has(product._id)) ?? [];
  return (
    <div className="store-container min-h-[60dvh] py-6 sm:py-10">
      <h1 className="mb-5 text-ui-page text-app-green">Your wishlist</h1>
      {loading ? <Loading label="Loading your wishlist" />
        : !user ? <Note title="Sign in to see your wishlist" text="Save the products you like and find them here on any device.">
          <Link to="/login" state={{ from: "/wishlist" }} className={button}>Sign in</Link>
        </Note>
        : list.error && !list.data ? <div role="alert"><Note title="We couldn't load your wishlist" text={list.error}>
          <button type="button" onClick={list.reload} className={button}>Try again</button>
        </Note></div>
        : !list.data ? <Loading label="Loading your wishlist" />
        : !products.length ? <Note title="Nothing saved yet" text="Tap the heart on a product to save it for later.">
          <Link to="/products" className={button}>Browse products</Link>
        </Note>
        : <ul className="wish-grid">{products.map((product) => <li key={product._id}><ProductCard product={product} /></li>)}</ul>}
    </div>
  );
}
