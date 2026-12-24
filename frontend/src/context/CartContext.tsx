/**
 * Shopping cart state for the storefront. Feature: cart and checkout.
 * CartProvider wraps the app. useCart() gives the items, count and total, add/update/remove/clear, and
 * whether the cart drawer is open.
 * The server cart (frontApisRoute/cart.ts) is the source of truth. Requests run one at a time so a late response
 * can't overwrite a newer change, and all state resets when the signed-in customer changes.
 * +, - and Remove change the screen at once (utils/sellerGroups.ts withLineChanged) and the server saves the change
 * behind it. Only the answer to the newest request is shown, so an older one can't undo a later press, and presses
 * made before a line's request leaves go in that one request. When a save fails, the cart is read again so the screen
 * shows what the server has, and the reason is shown. An Add to Cart
 * pressed while signed out is kept as a pending add and completed after sign-in. The cart is reloaded when the
 * connection comes back, so prices and stock are current before checkout.
 * addToCart ignores listings with checkoutAvailable === false; the server applies the same rule.
 * addToCart's optional onAdded runs once the server has saved the line, instead of opening the cart drawer (the
 * product page's "Buy now" uses it to go straight to checkout). A signed-out add ignores it: after sign-in the item
 * is added and the drawer opens as usual.
 * Phase 11: a cart may hold several sellers' listings. sellerGroups arranges the lines under their sellers with the
 * server's per-seller totals (utils/sellerGroups.ts), and cartTotals is the server's total for the whole cart
 * (null until the server has sent one). Both come from the server's answer, never from prices computed here.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import toast, { errorMessage } from "../components/toast/toast";
import { cartApi, type CartResponse } from "../frontApisRoute/cart";
import type { CartItem, Product } from "../types";
import { MAX_PER_PRODUCT } from "../utils/orderLimits";
import { groupCartItems, withLineChanged, type CartGroup, type SellerTotals } from "../utils/sellerGroups";
import { cartLines, lineKey, type LineRef } from "../utils/sellingOptions";
import { RECONNECTED_EVENT } from "../pwa/connection";
import { useCustomerAuth } from "./CustomerAuthContext";

/** An Add to Cart pressed while signed out, waiting for sign-in on the same page. */
export interface PendingCartAdd { product: Product; quantity: number; variantId?: string | undefined; from: string }
/** A price and stock check for one line, from a checkout quote. */
export interface QuotedLine { product: string; variant?: string; price: number; originalPrice: number; stock: number }
interface CartContextType {
  items: CartItem[];
  /** variantId: the selling option chosen; left out, the product's only option is added. */
  addToCart: (product: Product, quantity?: number, onAdded?: () => void, variantId?: string) => void;
  /** A line is a product and its chosen option: pass the cart item itself. */
  removeFromCart: (line: LineRef) => void;
  updateQuantity: (line: LineRef, quantity: number) => void;
  clearCart: () => Promise<void>;
  reloadCart: () => Promise<void>;
  cartCount: number;
  cartTotal: number;
  /** The lines under their sellers, with the server's totals for each seller. */
  sellerGroups: ReturnType<typeof groupCartItems<CartItem>>;
  /** The server's subtotal, delivery, tax and total for the whole cart; null before it has answered. */
  cartTotals: SellerTotals | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  refresh: () => void;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  applyQuote: (lines: QuotedLine[]) => void;
  pendingAdd: PendingCartAdd | null;
  completePendingAdd: () => void;
  cancelPendingAdd: () => void;
}
interface Snapshot { owner: string | null; items: CartItem[]; groups: CartGroup[]; totals: SellerTotals | null; loaded: boolean; error: string | null }
const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useCustomerAuth();
  const owner = user?._id ?? null;
  const [snapshot, setSnapshot] = useState<Snapshot>({ owner: null, items: [], groups: [], totals: null, loaded: false, error: null });
  const [busy, setBusy] = useState({ owner, count: 0 });
  const [attempt, setAttempt] = useState(0);
  const [modal, setModal] = useState({ owner, open: false });
  const setIsCartOpen = useCallback((open: boolean) => setModal({ owner, open }), [owner]);
  const pendingRef = useRef<PendingCartAdd | null>(null);
  const [pendingAdd, setPendingAdd] = useState<PendingCartAdd | null>(null);
  const session = useRef({ owner, generation: 0 });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // The newest request's number; whether the screen may show something the server hasn't confirmed; and, by line,
  // a quantity waiting for its request to leave.
  const latest = useRef(0);
  const stale = useRef(false);
  const unsent = useRef(new Map<string, number>());

  // Invalidate queued work and late responses before any passive effects run for a new account.
  useLayoutEffect(() => {
    session.current = { owner, generation: session.current.generation + 1 };
    unsent.current.clear();
    return () => { session.current = { owner: null, generation: session.current.generation + 1 }; };
  }, [owner]);

  // Serialize reads and writes so cart restoration cannot overwrite a just-added product.
  const enqueue = useCallback((request: (id: string) => Promise<CartResponse>, success?: () => void) => {
    if (!owner) return Promise.resolve();
    const generation = session.current.generation;
    const current = () => session.current.owner === owner && session.current.generation === generation;
    const ticket = ++latest.current;
    // A newer request is queued: its answer will be shown instead, so this one can't undo a press made since.
    const show = (result: CartResponse) => {
      if (ticket !== latest.current) { stale.current = true; return; }
      stale.current = false;
      setSnapshot({ owner, items: cartLines(result.items), groups: result.groups ?? [], totals: result.totals ?? null, loaded: true, error: null });
    };
    const task = queue.current.catch(() => {}).then(async () => {
      if (!current()) return;
      setBusy({ owner, count: 1 });
      try {
        const result = await request(owner);
        if (!current() || result.ownerId !== owner) return;
        show(result);
        success?.();
      } catch (failure) {
        if (!current()) return;
        // The screen may show a change that wasn't saved: read the cart again, so it shows what the server has.
        if (stale.current) {
          const fresh = await cartApi.list(owner).catch(() => null);
          if (!current()) return;
          if (fresh?.ownerId === owner) { show(fresh); throw failure; }
        }
        const message = errorMessage(failure, "Unable to update your cart");
        setSnapshot((previous) => previous.owner === owner
          ? { ...previous, loaded: true, error: message }
          : { owner, items: [], groups: [], totals: null, loaded: true, error: message });
        throw failure;
      }
    }).finally(() => {
      if (current()) setBusy((previous) => ({ owner, count: Math.max(0, previous.count - 1) }));
    });
    queue.current = task;
    return task;
  }, [owner]);

  useEffect(() => {
    if (owner) void enqueue(cartApi.list).catch(() => { /* Display the load error with a retry. */ });
  }, [owner, attempt, enqueue]);

  // Back online after losing the connection: the cart (kept on screen meanwhile) is read again from the server,
  // so prices, stock and any change made on another device are current before anyone checks out.
  useEffect(() => {
    if (!owner) return;
    const revalidate = () => { void enqueue(cartApi.list).catch(() => { /* Shown as the cart's load error, with a retry. */ }); };
    window.addEventListener(RECONNECTED_EVENT, revalidate);
    return () => window.removeEventListener(RECONNECTED_EVENT, revalidate);
  }, [owner, enqueue]);

  const notifyFailure = (failure: unknown) => toast.error(errorMessage(failure, "Unable to update your cart"));
  /** Saves the line on the server, then runs onAdded, or by default confirms it and opens the drawer (not on the basket page, which shows the line itself). */
  const putInCart = useCallback((product: Product, quantity: number, onAdded?: () => void, variantId?: string) => {
    void enqueue((id) => cartApi.add(id, product._id, Math.min(quantity, MAX_PER_PRODUCT), variantId), () => {
      if (onAdded) return onAdded();
      if (window.location.pathname !== "/cart") setIsCartOpen(true);
      toast.success(`${product.name} added to cart`, { duration: 2500 });
    }).catch(notifyFailure);
  }, [enqueue, setIsCartOpen]);
  const keepPending = useCallback((next: PendingCartAdd | null) => { pendingRef.current = next; setPendingAdd(next); }, []);
  const addToCart = useCallback((product: Product, quantity = 1, onAdded?: () => void, variantId?: string) => {
    if (product.checkoutAvailable === false) return;
    if (owner) putInCart(product, quantity, onAdded, variantId);
    else keepPending({ product, quantity, variantId, from: window.location.pathname + window.location.search + window.location.hash });
  }, [owner, putInCart, keepPending]);
  const completePendingAdd = useCallback(() => {
    const next = pendingRef.current;
    if (!owner || !next) return;
    keepPending(null);
    putInCart(next.product, next.quantity, undefined, next.variantId);
  }, [owner, keepPending, putInCart]);
  const cancelPendingAdd = useCallback(() => keepPending(null), [keepPending]);
  /** Shows a line's new quantity (0: without the line) at once, before the server has saved it. */
  const changeLine = (line: LineRef, quantity: number) => {
    stale.current = true;
    setSnapshot((previous) => previous.owner === owner ? { ...previous, ...withLineChanged(previous, line, quantity) } : previous);
  };
  const removeFromCart = (line: LineRef) => {
    if (!owner) return;
    changeLine(line, 0);
    void enqueue((id) => cartApi.remove(id, line), () => toast.info("Item removed from cart", { duration: 2500 })).catch(notifyFailure);
  };
  const updateQuantity = (line: LineRef, quantity: number) => {
    if (!owner) return;
    if (quantity <= 0) return removeFromCart(line);
    const wanted = Math.min(quantity, MAX_PER_PRODUCT);
    changeLine(line, wanted);
    // A request for this line is already waiting to leave: it sends the newest quantity, so quick presses are one request.
    const key = lineKey(line);
    const waiting = unsent.current.has(key);
    unsent.current.set(key, wanted);
    if (waiting) return;
    void enqueue((id) => {
      const newest = unsent.current.get(key) ?? wanted;
      unsent.current.delete(key);
      return cartApi.update(id, line, newest);
    }).catch(notifyFailure);
  };
  const clearCart = async () => {
    await enqueue(cartApi.clear, () => setIsCartOpen(false));
  };
  const reloadCart = () => enqueue(cartApi.list, () => setIsCartOpen(false));
  // Quote data is a temporary display update; only product and option IDs and quantities are persisted on the server.
  const applyQuote = useCallback((lines: QuotedLine[]) => {
    setSnapshot((previous) => {
      if (previous.owner !== owner) return previous;
      let changed = false;
      const items = previous.items.map((item) => {
        const line = lines.find((entry) => lineKey({ product: { _id: entry.product }, variant: entry.variant }) === lineKey(item));
        if (!line || (line.price === item.product.price && line.originalPrice === item.product.originalPrice && line.stock === item.product.stock)) return item;
        changed = true;
        const discount = line.originalPrice > line.price ? Math.round(((line.originalPrice - line.price) / line.originalPrice) * 100) : 0;
        return { ...item, product: { ...item.product, price: line.price, originalPrice: line.originalPrice, stock: line.stock, discount } };
      });
      return changed ? { ...previous, items } : previous;
    });
  }, [owner]);

  // Never render another account's snapshot, including the first render immediately after sign-out.
  const items = owner && snapshot.owner === owner ? snapshot.items : [];
  const current = !!owner && snapshot.owner === owner;
  const loading = authLoading || (!!owner && (snapshot.owner !== owner || !snapshot.loaded));
  const saving = busy.owner === owner && busy.count > 0;
  const error = owner && snapshot.owner === owner ? snapshot.error : null;
  return <CartContext.Provider value={{
    items, addToCart, removeFromCart, updateQuantity, clearCart, reloadCart,
    cartCount: items.reduce((sum, item) => sum + item.quantity, 0),
    cartTotal: items.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    sellerGroups: groupCartItems(items, current ? snapshot.groups : []),
    cartTotals: current ? snapshot.totals : null,
    loading, saving, error, refresh: () => setAttempt((value) => value + 1),
    isCartOpen: !!owner && modal.owner === owner && modal.open, setIsCartOpen, applyQuote,
    pendingAdd, completePendingAdd, cancelPendingAdd,
  }}>{children}</CartContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used within CartProvider");
  return context;
}
