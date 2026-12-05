import ProductShelf from "./ProductShelf";

export default function DealsShelf() {
  return (
    <ProductShelf
      id="deals"
      title="Weekly deals"
      query={{ onSale: true, stock: "in", sort: "discount", limit: 4 }}
      seeAll={{ to: "/deals", label: "See all deals" }}
      kind="deals"
    />
  );
}
