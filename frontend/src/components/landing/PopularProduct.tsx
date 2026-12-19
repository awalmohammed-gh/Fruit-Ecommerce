/**
 * PopularProduct: the home page's popular products shelf, a ProductShelf titled from the site content (Admin →
 * Settings → Homepage Content). Module: components/landing.
 */
import { useSiteContent } from "../../hooks/useSiteContent";
import ProductShelf from "./ProductShelf";

export default function PopularProduct() {
  const heading = useSiteContent().data?.sections.popular;
  return (
    <ProductShelf
      id="popular"
      title={heading?.heading || "Popular picks"}
      headingDetail={heading?.description || "Customer favourites for your weekly shop."}
      query={{ sort: "rating", stock: "in", limit: 36 }}
      seeAll={{ to: "/products", label: "View all" }}
      kind="popular"
    />
  );
}
