import ProductCard from "../card/ProductCard";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { cardIn, fadeUp, revealOnScroll } from "./motion";
import { productsApi } from "../../frontApisRoute/products";
import { useResource } from "../../hooks/useResource";
import { categoryPath } from "../../utils/links";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { useNearViewport } from "../../hooks/useNearViewport";

// "You may also like": the best-rated other products from the same category, on the product page.
const RelatedProduct = ({ category, excludeId }: { category: string; excludeId: string }) => {
  const { ref, near } = useNearViewport();
  const { data } = useResource(near ? `related:${category}:${excludeId}` : null, () => productsApi.list({ category, sort: "rating", limit: 5, view: "card" }));
  const products = (data?.products ?? []).filter((product) => product._id !== excludeId).slice(0, 4);
  const isPublic = useStoreCategories().categories.some((item) => item.slug === category);
  if (!near) return <section ref={ref} aria-hidden="true" />;
  if (!products.length) return null;
  return (
    <section aria-labelledby="related-heading" className="pd-related">
      <motion.div {...revealOnScroll} variants={fadeUp}>
        <p className="pd-related-eyebrow">Complete your basket</p>
        <div className="pd-related-head">
          <h2 id="related-heading">You may also like</h2>
          <Link to={isPublic ? categoryPath(category) : "/products"}>View more products <ArrowRight aria-hidden="true" /></Link>
        </div>
      </motion.div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
        {products.map((product, index) => <motion.div key={product._id} custom={index} variants={cardIn} {...revealOnScroll} className="grid min-w-0"><ProductCard product={product} /></motion.div>)}
      </div>
    </section>
  );
};
export default RelatedProduct;
