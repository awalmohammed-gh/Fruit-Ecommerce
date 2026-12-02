import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import ProductShelf, { type ShelfResult } from "./ProductShelf";

// Shown first on the deals shelf: the real numbers from this week's offers, shaped like a price tag.
function DealsTag({ products, total }: ShelfResult) {
  const best = Math.max(0, ...products.map((product) => product.discount));
  return (
    <Link to="/deals" className="deals-tag">
      <span className="deals-tag-hole" aria-hidden="true" />
      <span className="deals-tag-eyebrow">This week only</span>
      <span className="deals-tag-figure"><small>Up to</small>{best}<sup>%</sup><small>off</small></span>
      <span className="deals-tag-count">{total} {total === 1 ? "product" : "products"} on offer</span>
      <span className="deals-tag-cta">Shop all deals <ArrowRight aria-hidden="true" /></span>
    </Link>
  );
}

/** Today's biggest price cuts, in stock, biggest first. Replaces the old photo banner with the offers themselves. */
export default function DealsShelf() {
  return (
    <ProductShelf
      id="deals"
      lazy
      query={{ onSale: true, stock: "in", sort: "discount", limit: 12 }}
      heading={<div><p className="home-eyebrow">Weekly savings</p><h2>Today's deals</h2></div>}
      seeAll={{ to: "/deals", label: "See all deals" }}
      lead={(result) => <DealsTag {...result} />}
    />
  );
}
