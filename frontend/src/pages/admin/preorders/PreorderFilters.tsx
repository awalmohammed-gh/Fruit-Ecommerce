/**
 * PreorderFilters: the search box and the filters above the listings. Module: pages/admin/preorders.
 * Props: filters (from the address), choices (the sellers and categories that have pre-orders, from the server),
 * onChange(key, value), onClear. GreenFarm's own side has one seller, so its seller filter is left out.
 */
import { CalendarDaysIcon, RotateCcwIcon, StoreIcon, TagIcon } from "lucide-react";
import { SearchInput } from "../../../components/admin/Filters";
import type { PlatformPreorders } from "../../../frontApisRoute/preorders";
import { DATES, type PreorderFilters as Filters } from "../lib/preorderPage";
import { Pick } from "../orders/OrderFilters";
import shared from "../orders/orders.module.css";

interface Props { filters: Filters; choices: PlatformPreorders["choices"] | undefined; onChange: (key: string, value: string) => void; onClear: () => void }

export default function PreorderFilters({ filters: { owner, q, dates, vendor, category }, choices, onChange, onClear }: Props) {
  const sellers = choices?.sellers.map(({ _id, name }) => ({ value: _id, label: name })) ?? [];
  const categories = choices?.categories.map(({ slug, name }) => ({ value: slug, label: name })) ?? [];
  return (
    <div className={shared.filters}>
      <SearchInput label="Search pre-orders" placeholder="Search by product name, seller or listing ID" value={q} onChange={(value) => onChange("q", value)} />
      <Pick plain icon={CalendarDaysIcon} name="Dates" value={dates} options={DATES} onChange={(value) => onChange("dates", value)} />
      {!owner && <Pick plain icon={StoreIcon} name="Vendors" value={vendor} options={[{ value: "", label: "All Vendors" }, ...sellers]} onChange={(value) => onChange("vendor", value)} />}
      <Pick plain icon={TagIcon} name="Categories" value={category} options={[{ value: "", label: "All Categories" }, ...categories]} onChange={(value) => onChange("category", value)} />
      {!!(q || dates || vendor || category) && <button type="button" className={shared.clear} onClick={onClear}><RotateCcwIcon aria-hidden="true" /> Clear filters</button>}
    </div>
  );
}
