import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { motion } from "motion/react";
import ProductCard from "../card/ProductCard";
import { cardIn, fadeUp, revealOnScroll } from "../common/motion";
import { productsApi } from "../../frontApisRoute/products";
import { useResource } from "../../hooks/useResource";
import { useSiteContent } from "../../hooks/useSiteContent";
import { useNearViewport } from "../../hooks/useNearViewport";

// Best-rated products in stock; until anything has reviews this is simply the newest stock.
const PopularProduct = () => {
  const { ref, near } = useNearViewport(false);
  const { data, error, reload } = useResource(near ? "popular-products" : null, () => productsApi.list({ sort: "rating", stock: "in", limit: 8, view: "card" }));
  const products = data?.products ?? [];
  // Heading wording from Admin → Settings → Homepage Content.
  const heading = useSiteContent().data?.sections.popular;

  return (
    <section ref={ref} className="home-popular" aria-labelledby="popular-heading">
      <motion.div className="flex flex-wrap items-end justify-between gap-4 mb-6" {...revealOnScroll} variants={fadeUp}>
        <div>
          {(heading?.eyebrow ?? "Our bestsellers") && <p className="text-ui-caption uppercase tracking-[0.18em] font-semibold text-app-orange-dark mb-2">{heading?.eyebrow && heading.eyebrow !== "Make room for your favourites" ? heading.eyebrow : "Our bestsellers"}</p>}
          <h2 id="popular-heading" className="font-serif text-ui-section text-app-green">{heading?.heading ?? "Popular picks"}</h2>
          {<p className="text-ui-body text-app-text-light mt-2">{heading?.description && heading.description !== "Explore some of our highest-rated groceries." ? heading.description : "Customer favourites, always fresh and great value."}</p>}
        </div>
        <Link to="/products" className="inline-flex items-center gap-2 text-ui-body font-semibold text-app-green hover:text-app-orange-dark">View all products <ArrowRight className="size-4" aria-hidden="true" /></Link>
      </motion.div>
      {error && <div className="home-catalog-status" role="alert"><p>We couldn't load the latest products.</p><button onClick={reload}>Try again</button></div>}
      {data && !products.length && <p className="home-catalog-status">Fresh picks are on their way. <Link to="/products">Explore the shop</Link></p>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
        {/* "grid" on the wrapper keeps cards stretched to equal heights per row. */}
        {data ? products.map((product, index) => <motion.div key={product._id} custom={index} variants={cardIn} {...revealOnScroll} className="grid min-w-0"><ProductCard product={product} /></motion.div>)
          : !error && Array.from({ length: 8 }, (_, index) => <div key={index} className="aspect-[3/4] rounded-2xl bg-white border border-app-border animate-pulse" aria-hidden="true" />)}
      </div>
    </section>
  );
};
export default PopularProduct;
