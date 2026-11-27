import { useId, useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import type { ShopCategory } from "../../hooks/useStoreCategories";
import { catalogQuery } from "../../utils/catalogFilters";

interface Props {
  categories: ShopCategory[];
  params: URLSearchParams;
  ceiling: number;
  updateFilter: (key: string, value: string) => void;
  setPrice: (min: string, max: string) => void;
  clearFilters: () => void;
}

function PriceRange({ min, max, ceiling, onApply }: { min: number; max: number; ceiling: number; onApply: Props["setPrice"] }) {
  const [range, setRange] = useState([min, max]);
  const apply = () => onApply(range[0] === 0 ? "" : String(range[0]), range[1] === ceiling ? "" : String(range[1]));
  return <div className="catalog-price-range">
    <p>GH₵{range[0]} - GH₵{range[1]}</p>
    <div className="catalog-range-track" style={{ background: `linear-gradient(to right,#e2e7dc ${range[0]! / ceiling * 100}%,#173f2a ${range[0]! / ceiling * 100}%,#173f2a ${range[1]! / ceiling * 100}%,#e2e7dc ${range[1]! / ceiling * 100}%)` }}>
      <input type="range" min="0" max={ceiling} step="1" value={range[0]} aria-label="Minimum price" onChange={event => setRange([Math.min(Number(event.target.value), range[1]!), range[1]!])} onPointerUp={apply} onKeyUp={event => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) apply(); }} />
      <input type="range" min="0" max={ceiling} step="1" value={range[1]} aria-label="Maximum price" onChange={event => setRange([range[0]!, Math.max(Number(event.target.value), range[0]!)])} onPointerUp={apply} onKeyUp={event => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) apply(); }} />
    </div>
  </div>;
}

export default function CatalogFilters({ categories, params, ceiling, updateFilter, setPrice, clearFilters }: Props) {
  const id = useId();
  const query = catalogQuery(params);
  const allCount = categories.reduce((sum, category) => sum + category.productCount, 0);
  const stock = params.get("stock") === "all" ? "all" : query.stock;
  const changeStock = (value: "in" | "out", checked: boolean) => {
    const other = value === "in" ? "out" : "in";
    const otherChecked = stock === other || stock === "all";
    updateFilter("stock", checked ? otherChecked ? "all" : value : otherChecked ? other : "");
  };
  return <div className="catalog-filter-panel">
    <div className="catalog-filter-title"><h2><SlidersHorizontal size={20} aria-hidden="true" /> Filters</h2><button type="button" onClick={clearFilters}>Clear all</button></div>
    <details open className="catalog-filter-group"><summary>Departments <ChevronDown size={18} aria-hidden="true" /></summary><fieldset><legend className="sr-only">Departments</legend>
      <label><input type="radio" name={`${id}-category`} checked={!query.category} onChange={() => updateFilter("category", "")} /><span>All Groceries <small>({allCount})</small></span></label>
      {categories.map(category => <label key={category.slug}><input type="radio" name={`${id}-category`} checked={query.category === category.slug} onChange={() => updateFilter("category", category.slug)} /><span>{category.name} <small>({category.productCount})</small></span></label>)}
    </fieldset></details>
    <details open className="catalog-filter-group"><summary>Price Range <ChevronDown size={18} aria-hidden="true" /></summary><PriceRange key={`${query.minPrice}:${query.maxPrice}:${ceiling}`} min={Math.min(Number(query.minPrice ?? 0), ceiling)} max={Math.min(Number(query.maxPrice ?? ceiling), ceiling)} ceiling={ceiling} onApply={setPrice} /></details>
    <details open className="catalog-filter-group"><summary>Availability <ChevronDown size={18} aria-hidden="true" /></summary><fieldset><legend className="sr-only">Availability</legend>
      <label><input type="checkbox" checked={stock === "in" || stock === "all"} onChange={event => changeStock("in", event.target.checked)} /><span>In Stock</span></label>
      <label><input type="checkbox" checked={stock === "out" || stock === "all"} onChange={event => changeStock("out", event.target.checked)} /><span>Out of Stock</span></label>
    </fieldset></details>
    <details open className="catalog-filter-group"><summary>Dietary / Preferences <ChevronDown size={18} aria-hidden="true" /></summary><fieldset><legend className="sr-only">Dietary preferences</legend>
      <label><input type="checkbox" checked={query.organic === "true"} onChange={event => updateFilter("organic", event.target.checked ? "true" : "")} /><span>Organic</span></label>
      {["Gluten-Free", "Dairy-Free", "Vegan"].map(label => <label key={label} className="catalog-disabled" title="Verified dietary labels are not available in this catalog yet."><input type="checkbox" disabled /><span>{label}</span></label>)}
    </fieldset><p className="catalog-filter-note">More verified dietary filters coming soon.</p></details>
    <details open className="catalog-filter-group"><summary>Delivery Options <ChevronDown size={18} aria-hidden="true" /></summary><fieldset><legend className="sr-only">Delivery options</legend>
      <label><input type="checkbox" checked readOnly aria-label="Standard delivery is available for all products" /><span>Standard Delivery<small className="delivery-option-detail">Across Accra</small></span></label>
      <label className="catalog-disabled"><input type="checkbox" disabled /><span>Express Delivery<small className="delivery-option-detail">Not available yet</small></span></label>
    </fieldset></details>
  </div>;
}
