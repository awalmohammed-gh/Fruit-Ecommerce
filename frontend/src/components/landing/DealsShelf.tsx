/**
 * DealsShelf: the home page shelf of products on offer, a ProductShelf with the deals query. Module: components/landing.
 */
import ProductShelf from "./ProductShelf";

export default function DealsShelf() {
  return (
    <ProductShelf
      id="deals"
      title="Deals of the Week"
      query={{ onSale: true, stock: "in", sort: "saving", limit: 6 }}
      seeAll={{ to: "/deals?sort=saving", label: "See all deals" }}
      kind="deals"
    />
  );
}
