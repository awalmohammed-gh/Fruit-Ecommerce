/**
 * CountedBoost: one list item with a paid boost in it, counted when shoppers see or open it (hooks/useBoostCount.ts).
 * Module: storefront; used by landing/SponsoredRow.tsx, landing/ProductShelf.tsx and pages/VendorDirectory.tsx.
 * CountedProduct is the same for a product, whose own page is the only thing that counts as opening it.
 */
import { useRef, type ReactNode } from "react";
import type { BoostPlace } from "../../frontApisRoute/boosts";
import { useBoostCount, type CountedAs } from "../../hooks/useBoostCount";
import type { Product } from "../../types";
import { productPath } from "../../utils/links";

export default function CountedBoost({ boost, children }: { boost: CountedAs; children: ReactNode }) {
  const box = useRef<HTMLLIElement>(null);
  return <li ref={box} {...useBoostCount(box, boost)}>{children}</li>;
}

export function CountedProduct({ product, place, children }: { product: Product; place: BoostPlace; children: ReactNode }) {
  return <CountedBoost boost={{ visit: product, shown: { place, product: product._id }, ...(product.seller && { seller: product.seller.slug }), to: productPath(product) }}>{children}</CountedBoost>;
}
