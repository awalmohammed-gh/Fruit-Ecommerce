/**
 * Filter sidebar and mobile drawer for the product catalogue and search results. Feature: marketplace discovery.
 * Parent: pages/Product.tsx, which owns the URL search params. Feature-specific, not a shared component.
 * Props: categories (choices), params (current URL filters), ceiling (highest price, for the price slider), and
 * updateFilter / setPrice / clearFilters, which rewrite the URL. Filters live in the URL so a filtered page can be
 * shared and survives a reload.
 * Children: PriceRange keeps the slider position in local state until the thumb is let go (or a key is), and stays in place
 * when the new prices come back, so the keyboard keeps its place. VendorChoice searches the public
 * vendor directory (publicVendorsApi through useResource) only while it is open, shows loading, retry and
 * "No vendors found" states, and loads the selected vendor's name for its label.
 */
import { useId, useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { Link } from "react-router-dom";
import { publicVendorsApi } from "../../frontApisRoute/vendors";
import { useResource } from "../../hooks/useResource";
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
  // The prices changed elsewhere (Clear all, a filter chip, the back button): follow them.
  const [saved, setSaved] = useState([min, max]);
  if (saved[0] !== min || saved[1] !== max) { setSaved([min, max]); setRange([min, max]); }
  const apply = () => { if (range[0] !== min || range[1] !== max) onApply(range[0] === 0 ? "" : String(range[0]), range[1] === ceiling ? "" : String(range[1])); };
  return <div className="catalog-price-range">
    <p>GH₵{range[0]} - GH₵{range[1]}</p>
    {/* Two thumbs on one track. When both are at the top end the lower one is put above, or it could never be moved back. */}
    <div className="catalog-range-track" style={{ background: `linear-gradient(to right,#e2e7dc ${range[0]! / ceiling * 100}%,#173f2a ${range[0]! / ceiling * 100}%,#173f2a ${range[1]! / ceiling * 100}%,#e2e7dc ${range[1]! / ceiling * 100}%)` }}>
      <input type="range" min="0" max={ceiling} step="1" value={range[0]} aria-label="Minimum price" style={range[0]! > ceiling / 2 ? { zIndex: 3 } : undefined} onChange={event => setRange([Math.min(Number(event.target.value), range[1]!), range[1]!])} onPointerUp={apply} onPointerCancel={apply} onKeyUp={event => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) apply(); }} />
      <input type="range" min="0" max={ceiling} step="1" value={range[1]} aria-label="Maximum price" onChange={event => setRange([range[0]!, Math.max(Number(event.target.value), range[0]!)])} onPointerUp={apply} onPointerCancel={apply} onKeyUp={event => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) apply(); }} />
    </div>
  </div>;
}

/** Loads a short server-filtered list when the vendor section opens. */
function VendorChoice({ selected, update }: { selected?: string; update: Props["updateFilter"] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const result = useResource(open ? `filter-vendors:${name}` : null, () => publicVendorsApi.list({ q: name, limit: 12 }));
  const options = result.loading || result.error ? [] : result.data?.vendors ?? [];
  const profile = useResource(selected ? `public-vendor:${selected}` : null, () => publicVendorsApi.profile(selected!));
  const current = profile.data?.vendor.slug === selected ? profile.data?.vendor : undefined;
  return <details className="catalog-filter-group" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Vendor <ChevronDown size={18} aria-hidden="true" /></summary>
    <form className="grid gap-2 pb-3" onSubmit={event => { event.preventDefault(); setName(String(new FormData(event.currentTarget).get("vendorName") || "").trim()); }}>
      <input type="search" name="vendorName" aria-label="Find a vendor by name" placeholder="Vendor name" maxLength={100} className="min-w-0 rounded-lg border border-app-border px-2 py-1" />
      <button type="submit" className="text-left text-ui-caption font-semibold text-app-green underline">Find vendors</button>
    </form>
    <label className="grid gap-1 text-ui-caption">Choose vendor
      <select value={selected || ""} onChange={event => update("vendor", event.target.value)} className="w-full min-w-0 rounded-lg border border-app-border px-2 py-1">
        <option value="">All vendors</option>
        {selected && !options.some(vendor => vendor.slug === selected) && <option value={selected}>{current?.name || selected}</option>}
        {options.map(vendor => <option key={vendor.slug} value={vendor.slug}>{vendor.name}</option>)}
      </select>
    </label>
    {result.loading && <p role="status" className="catalog-filter-note">Loading vendors…</p>}
    {result.error && <button type="button" onClick={result.reload}>Retry vendor search</button>}
    {name && !result.loading && !result.error && options.length === 0 && <p className="catalog-filter-note">No vendors found.</p>}
    <Link to="/vendors" className="mt-2 inline-block text-ui-caption text-app-green underline">Browse all vendors</Link>
  </details>;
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
    <VendorChoice selected={query.vendor} update={updateFilter} />
    <details open className="catalog-filter-group"><summary>Price Range <ChevronDown size={18} aria-hidden="true" /></summary><PriceRange min={Math.min(Number(query.minPrice ?? 0), ceiling)} max={Math.min(Number(query.maxPrice ?? ceiling), ceiling)} ceiling={ceiling} onApply={setPrice} /></details>
    <details open className="catalog-filter-group"><summary>Availability <ChevronDown size={18} aria-hidden="true" /></summary><fieldset><legend className="sr-only">Availability</legend>
      <label><input type="checkbox" checked={stock === "in" || stock === "all"} onChange={event => changeStock("in", event.target.checked)} /><span>In Stock</span></label>
      <label><input type="checkbox" checked={stock === "out" || stock === "all"} onChange={event => changeStock("out", event.target.checked)} /><span>Out of Stock</span></label>
      <label><input type="checkbox" checked={query.availability === "preorder"} onChange={event => updateFilter("availability", event.target.checked ? "preorder" : "")} /><span>Pre-order</span></label>
    </fieldset></details>
    <details className="catalog-filter-group"><summary>Rating and offers <ChevronDown size={18} aria-hidden="true" /></summary>
      <label className="grid gap-1 text-ui-caption">Minimum product rating
        <select value={query.minRating ?? ""} onChange={event => updateFilter("minRating", event.target.value)} className="rounded-lg border border-app-border px-2 py-1">
          <option value="">Any rating</option><option value="3">3 stars and up</option><option value="4">4 stars and up</option><option value="4.5">4.5 stars and up</option>
        </select>
      </label>
      <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={Boolean(query.onSale)} onChange={event => updateFilter("onSale", event.target.checked ? "true" : "")} /> On sale</label>
    </details>
    <details className="catalog-filter-group"><summary>Seller location <ChevronDown size={18} aria-hidden="true" /></summary>
      <form key={query.location ?? ""} className="grid gap-2" onSubmit={event => { event.preventDefault(); updateFilter("location", String(new FormData(event.currentTarget).get("location") || "").trim()); }}>
        <input name="location" aria-label="Seller city or region" placeholder="City or region" defaultValue={query.location} maxLength={120} className="min-w-0 rounded-lg border border-app-border px-2 py-1" />
        <button type="submit" className="text-left text-ui-caption font-semibold text-app-green underline">Apply location</button>
      </form>
    </details>
    <details className="catalog-filter-group"><summary>Dietary preferences <ChevronDown size={18} aria-hidden="true" /></summary><fieldset><legend className="sr-only">Dietary preferences</legend>
      <label><input type="checkbox" checked={query.organic === "true"} onChange={event => updateFilter("organic", event.target.checked ? "true" : "")} /><span>Organic</span></label>
    </fieldset></details>
  </div>;
}
