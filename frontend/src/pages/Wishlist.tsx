/**
 * Your wishlist (/wishlist): the products the customer saved, newest first, as ordinary product cards with today's
 * price and stock (GET /api/wishlist/products). Feature: wishlist. The heart on a card removes it at once.
 * Signed out: an invitation to sign in (and back here). Loading, error with retry, and empty states.
 */
import { HeartIcon } from "lucide-react";
import ProductCard from "../components/card/ProductCard";
import Loading from "../components/card/Loading";
import PageNote from "../components/common/PageNote";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { useWishlist } from "../context/WishlistContext";
import { wishlistApi } from "../frontApisRoute/wishlist";
import { useResource } from "../hooks/useResource";
import "../components/wishlist/wishlist.css";

export default function Wishlist() {
  const { user, loading } = useCustomerAuth();
  const { has } = useWishlist();
  const list = useResource(user ? `wishlist-products:${user._id}` : null, wishlistApi.products, user?._id ?? null);
  const products = list.data?.products.filter((product) => has(product._id)) ?? [];
  return (
    <div className="store-container min-h-[60dvh] py-6 sm:py-10">
      <h1 className="mb-5 text-ui-page text-app-green">Your wishlist</h1>
      {loading ? <Loading label="Loading your wishlist" />
        : !user ? <PageNote icon={HeartIcon} title="Sign in to see your wishlist" text="Save the products you like and find them here on any device."
          action={{ label: "Sign in", to: "/login", state: { from: "/wishlist" } }} />
        : list.error && !list.data ? <PageNote alert icon={HeartIcon} title="We couldn't load your wishlist" text={list.error} action={{ label: "Try again", onClick: list.reload }} />
        : !list.data ? <Loading label="Loading your wishlist" />
        : !products.length ? <PageNote icon={HeartIcon} title="Nothing saved yet" text="Tap the heart on a product to save it for later." action={{ label: "Browse products", to: "/products" }} />
        : <ul className="wish-grid">{products.map((product) => <li key={product._id}><ProductCard product={product} /></li>)}</ul>}
    </div>
  );
}
