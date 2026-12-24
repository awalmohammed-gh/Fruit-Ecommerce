/**
 * useCheckout: everything the checkout page knows and does. Module: hooks; used by pages/Checkout.tsx only.
 *
 * It checks out the whole cart, or with `slug` only that seller's lines ("Buy now" on a product page), in stock or
 * pre-ordered (`mode`). Both answers from the server are brought to one shape (utils/oneCheckout.ts wholeQuote), so the
 * page is the same for both.
 *
 * Request lifecycle:
 * 1. The lines come from CartContext (the server cart).
 * 2. The server prices them for the chosen address (GET /api/checkout/quote, or /api/checkout/:slug/quote). A different
 *    address or any cart change asks again; until the new prices are in, ordering waits (`ready`).
 * 3. place() sends the address, the instructions, the total shown (the server refuses to charge a different one), the
 *    pre-order dates accepted and this attempt's Idempotency-Key, so a double click or a retry places one order.
 * 4. The order's page opens as the confirmation, and the cart reloads behind it.
 *
 * Every amount is the server's; nothing worked out in the browser is charged.
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast, { errorMessage } from "../components/toast/toast";
import { useCart } from "../context/CartContext";
import { checkoutApi, type OneQuote } from "../frontApisRoute/checkout";
import { newCheckoutKey } from "../utils/orderLimits";
import { wholeQuote } from "../utils/oneCheckout";
import type { SaleMode } from "../utils/preorders";
import { lineKey } from "../utils/sellingOptions";
import { useAddresses } from "./useAddresses";
import { useResource } from "./useResource";

export function useCheckout(slug: string | null, mode: SaleMode) {
  const navigate = useNavigate();
  const cart = useCart();
  const items = slug ? cart.sellerGroups.find((group) => group.seller.slug === slug && group.mode === mode)?.items ?? [] : cart.items;
  const saved = useAddresses(items.length > 0);
  const [addressId, setAddressId] = useState("");
  const address = saved.addresses.find((item) => item._id === addressId) ?? saved.addresses.find((item) => item.isDefault) ?? saved.addresses[0];
  const [instructions, setInstructions] = useState("");
  const [placing, setPlacing] = useState(false);
  const inFlight = useRef(false);
  const [checkoutKey] = useState(newCheckoutKey);
  const [orderError, setOrderError] = useState("");
  // The pre-order dates the customer accepted: if they change, the tick goes away by itself.
  const [acceptedTerms, setAcceptedTerms] = useState("");

  // The key names everything the prices depend on: the seller, the address and the lines.
  const lines = items.map((item) => `${lineKey(item)}:${item.quantity}`).join(",");
  const waiting = !items.length || cart.saving || cart.loading || saved.loading;
  const prices = useResource(waiting ? null : `checkout:${slug ?? ""}:${mode}:${address?._id ?? ""}:${lines}`, async (): Promise<OneQuote> =>
    (slug ? wholeQuote((await checkoutApi.quote(slug, address?._id, mode)).quote, mode) : (await checkoutApi.quoteAll(address?._id)).quote));
  const quote = prices.data;
  const { applyQuote } = cart;
  useEffect(() => { if (quote) applyQuote(quote.parts.flatMap((part) => part.items)); }, [quote, applyQuote]);

  const problems = quote?.problems ?? [];
  const terms = quote?.terms ?? "";
  const accepted = !terms || acceptedTerms === terms;
  // Ordering waits for fresh prices for this exact address and cart, with delivery available and no problems.
  const ready = !!address && !saved.loading && !saved.saving && !saved.error && !!quote?.delivery && !quote.delivery.unavailable.length && quote.parts.length > 0
    && !prices.loading && !prices.error && !problems.length && !cart.loading && !cart.saving && !cart.error && (mode === "now" || !!terms);

  /** Takes out what can't be bought any more and lowers what there is too little of. */
  const fixCart = () => {
    for (const { productId, variantId, reason, available } of problems) {
      const line = { product: { _id: productId }, variant: variantId };
      if (reason === "unavailable" || available === 0) cart.removeFromCart(line);
      else cart.updateQuantity(line, available);
    }
    // A line the cart no longer shows changes nothing on this page when it goes, so ask for the new prices ourselves.
    prices.reload();
  };

  const place = async () => {
    if (!ready || !accepted || !address || !quote || inFlight.current) return;
    inFlight.current = true;
    setPlacing(true);
    setOrderError("");
    try {
      const order = { addressId: address._id, deliveryInstructions: instructions.trim(), expectedTotal: quote.total, ...(terms && { acceptedTerms: true, expectedTerms: terms }) };
      const receipt = slug
        ? `/my-orders/${(await checkoutApi.place(slug, { ...order, ...(mode === "preorder" && { mode }) }, checkoutKey)).order._id}`
        : `/my-orders/checkout/${(await checkoutApi.placeAll(order, checkoutKey)).checkout._id}`;
      toast.success("Order placed");
      navigate(receipt, { replace: true, state: { placed: true } });
      // The receipt opens straight away and the cart refreshes behind it, so this page never shows an empty cart or
      // asks for new prices for what was just bought.
      void cart.reloadCart().catch(() => toast.error("Your order was placed. Reload your cart to see the updated items."));
    } catch (failure) {
      // Nothing was placed. A changed total or cart shows the new prices; the customer looks again and retries.
      const message = errorMessage(failure, "Unable to place your order");
      setOrderError(message);
      toast.error(message);
      prices.reload();
    } finally {
      inFlight.current = false;
      setPlacing(false);
    }
  };

  return {
    cart, items, quote, problems, address, instructions, setInstructions, accepted, ready, placing, orderError, fixCart, place,
    chooseAddress: setAddressId,
    acceptDates: (checked: boolean) => setAcceptedTerms(checked ? terms : ""),
    /** The amounts are being worked out again. */
    calculating: !quote || prices.loading,
    /** No address yet: the delivery fee is unknown, so the total can't include it. */
    noAddress: !address && !saved.loading,
    pricesError: prices.error, reloadPrices: prices.reload,
  };
}
