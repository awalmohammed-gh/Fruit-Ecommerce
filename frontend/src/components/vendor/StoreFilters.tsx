/**
 * StoreFilters: the filter sidebar of a seller's shop page (Phase 15, taken out of pages/VendorStore.tsx).
 * Module: components/vendor; styles in pages/vendor-store.css.
 *
 * Category (with each category's product count), price range, product rating and availability. On phones the
 * fields fold away behind "Filter products". Every choice is written to the address by the page (change and
 * setPrice), so the server does the filtering.
 * Props: categories (the seller's categories with counts), nameOf(slug) (a category's name), query (the current
 * filters), change(key, value), setPrice(min, max), reset (the address without filters), filtered (any filter on).
 */
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, LayoutGrid, Package, Star, Tag } from "lucide-react";
import type { ProductQuery } from "../../frontApisRoute/products";
import type { VendorCategoryCount } from "../../frontApisRoute/vendors";
import { count } from "./storeLinks";

const priceRanges = [
  { label: "Any price", min: "", max: "" },
  { label: "Under GH₵20", min: "", max: "19.99" },
  { label: "GH₵20–49.99", min: "20", max: "49.99" },
  { label: "GH₵50–99.99", min: "50", max: "99.99" },
  { label: "GH₵100 and above", min: "100", max: "" },
];
const ratingChoices = [4.5, 4, 3.5];

/** The filter sidebar; see the file comment. */
export default function StoreFilters({ categories, nameOf, query, change, setPrice, reset, filtered }: {
  categories: VendorCategoryCount[];
  nameOf: (slug: string) => string;
  query: ProductQuery;
  change: (key: string, value: string) => void;
  setPrice: (min: string, max: string) => void;
  reset: string;
  filtered: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const filtersId = useId();
  const matchedRange = priceRanges.findIndex(range => range.min === String(query.minPrice ?? "") && range.max === String(query.maxPrice ?? ""));
  const selectedRating = query.minRating;
  return (
    <aside className="vendor-store-sidebar" aria-label="Shop filters">
      <div className="vendor-store-filter-panel" data-expanded={expanded || undefined}>
        <button className="vendor-store-filter-toggle" type="button" aria-expanded={expanded} aria-controls={filtersId} onClick={() => setExpanded(!expanded)}>
          Filter products <ChevronDown aria-hidden="true" />
        </button>
        <div id={filtersId} className="vendor-store-filter-fields">
          {categories.length > 0 && (
            <fieldset>
              <legend><LayoutGrid aria-hidden="true" /> Categories</legend>
              <label><input type="radio" name="shop-category" checked={!query.category} onChange={() => change("category", "")} /> All products</label>
              {categories.map(category => (
                <label key={category.slug}><input type="radio" name="shop-category" checked={query.category === category.slug} onChange={() => change("category", category.slug)} />
                  <span>{nameOf(category.slug)}</span><small>{count.format(category.count)}</small>
                </label>
              ))}
            </fieldset>
          )}
          <fieldset>
            <legend><Tag aria-hidden="true" /> Price range</legend>
            {priceRanges.map(({ label, min, max }, index) => (
              <label key={label}><input type="radio" name="shop-price" checked={matchedRange === index} onChange={() => setPrice(min, max)} />{label}</label>
            ))}
            {matchedRange === -1 && <label><input type="radio" name="shop-price" checked readOnly /> Custom price range</label>}
          </fieldset>
          <fieldset>
            <legend><Star aria-hidden="true" /> Product rating</legend>
            <label><input type="radio" name="shop-rating" checked={!selectedRating} onChange={() => change("minRating", "")} /> Any rating</label>
            {ratingChoices.map(rating => (
              <label key={rating}><input type="radio" name="shop-rating" checked={selectedRating === rating} onChange={() => change("minRating", String(rating))} /> {rating.toFixed(1)} stars and above</label>
            ))}
            {selectedRating && !ratingChoices.includes(selectedRating) && <label><input type="radio" name="shop-rating" checked readOnly /> {selectedRating} stars and above</label>}
          </fieldset>
          <fieldset>
            <legend><Package aria-hidden="true" /> Availability</legend>
            <label><input type="checkbox" checked={query.stock === "in"} onChange={event => change("stock", event.target.checked ? "in" : "")} /> In stock only</label>
            {query.stock === "out" && <label><input type="checkbox" checked onChange={() => change("stock", "")} /> Out of stock only</label>}
          </fieldset>
          {filtered && <Link to={reset} className="vendor-store-reset">Clear filters</Link>}
        </div>
      </div>
    </aside>
  );
}
