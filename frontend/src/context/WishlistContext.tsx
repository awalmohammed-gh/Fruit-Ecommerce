/**
 * The signed-in customer's wishlist: which products are saved, how many, and saving or removing one. Module: wishlist.
 * Used by the hearts (components/wishlist/WishlistButton.tsx), the Wishlist tab's badge and pages/Wishlist.tsx.
 * A press changes the heart and the count at once; if the server refuses, they go back and the reason is shown.
 * Signed out: the shopper goes to sign in and comes back to the same page; the product is remembered for that tab only
 * (sessionStorage) and saved once they are back. Data is scoped to the account, so another one never sees it.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import toast, { errorMessage } from "../components/toast/toast";
import { wishlistApi } from "../frontApisRoute/wishlist";
import { useResource } from "../hooks/useResource";
import { signInReturnPath } from "../utils/customerRedirect";
import { useCustomerAuth } from "./CustomerAuthContext";

export interface WishlistProduct { _id: string; name: string }
interface Wishlist {
  has: (id: string) => boolean;
  /** Saved products the shop shows; 0 while signed out or loading. */
  count: number;
  toggle: (product: WishlistProduct) => void;
}
const WishlistContext = createContext<Wishlist | undefined>(undefined);
const SAVE_AFTER_SIGN_IN = "greenfarm:wishlist-after-sign-in";

function takeWaiting(): WishlistProduct | null {
  try {
    const waiting = JSON.parse(sessionStorage.getItem(SAVE_AFTER_SIGN_IN) ?? "null") as Partial<WishlistProduct> | null;
    sessionStorage.removeItem(SAVE_AFTER_SIGN_IN);
    return typeof waiting?._id === "string" && typeof waiting.name === "string" ? { _id: waiting._id, name: waiting.name } : null;
  } catch { return null; }
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user } = useCustomerAuth();
  const owner = user?._id ?? null;
  const navigate = useNavigate();
  const location = useLocation();
  const { data, update } = useResource(owner ? `wishlist:${owner}` : null, wishlistApi.ids, owner);
  const ids = useMemo(() => new Set(data?.ids), [data]);
  const saving = useRef(new Set<string>());

  const change = useCallback(async ({ _id, name }: WishlistProduct, save: boolean) => {
    if (saving.current.has(_id)) return;
    saving.current.add(_id);
    const show = (saved: boolean) => update((list) => ({ ids: [...(saved ? [_id] : []), ...list.ids.filter((id) => id !== _id)] }));
    show(save);
    try {
      await (save ? wishlistApi.save(_id) : wishlistApi.remove(_id));
      toast.success(save ? `${name} saved to your wishlist` : `${name} removed from your wishlist`, { duration: 2500 });
    } catch (error) {
      show(!save);
      toast.error(errorMessage(error, "We couldn't update your wishlist. Please try again."));
    } finally { saving.current.delete(_id); }
  }, [update]);

  // Back from signing in: save the product whose heart was pressed.
  const ready = !!data;
  useEffect(() => {
    if (!ready) return;
    const waiting = takeWaiting();
    if (waiting && !ids.has(waiting._id)) void Promise.resolve().then(() => change(waiting, true));
  }, [ready, ids, change]);

  const toggle = (product: WishlistProduct) => {
    if (!owner) {
      try { sessionStorage.setItem(SAVE_AFTER_SIGN_IN, JSON.stringify({ _id: product._id, name: product.name })); } catch { /* storage blocked: they press it again */ }
      navigate("/login", { state: { from: signInReturnPath(location) } });
      return;
    }
    if (ready) void change(product, !ids.has(product._id));
  };
  return <WishlistContext.Provider value={{ has: (id) => ids.has(id), count: ids.size, toggle }}>{children}</WishlistContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWishlist() {
  const context = useContext(WishlistContext);
  if (!context) throw new Error("useWishlist must be used within WishlistProvider");
  return context;
}
