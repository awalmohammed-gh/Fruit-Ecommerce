/**
 * DeliveryFilters: the search box and the four choices above the Delivery Assignments table. Module:
 * pages/admin/delivery. Props: filters (from the address), sellers (those that have orders), onChange(key, value), onClear.
 */
import { CalendarDaysIcon, CreditCardIcon, MapPinIcon, RotateCcwIcon, StoreIcon } from "lucide-react";
import { SearchInput } from "../../../components/admin/Filters";
import { PAYMENTS, PLACED, type filtersFrom } from "../lib/deliveryPage";
import { AREAS } from "./areas";
import { Pick } from "../orders/OrderFilters";
import list from "../orders/orders.module.css";

interface Props { filters: ReturnType<typeof filtersFrom>; sellers: { _id: string; name: string }[]; onChange: (key: string, value: string) => void; onClear: () => void }

export default function DeliveryFilters({ filters: { q, vendor, area, payment, days }, sellers, onChange, onClear }: Props) {
  return (
    <div className={list.filters}>
      <SearchInput label="Search deliveries" placeholder="Order, customer, vendor" value={q} onChange={(value) => onChange("q", value)} />
      <Pick plain icon={StoreIcon} name="Vendor" value={vendor} options={[{ value: "", label: "All Vendors" }, ...sellers.map(({ _id, name }) => ({ value: _id, label: name }))]} onChange={(value) => onChange("vendor", value)} />
      <Pick plain icon={MapPinIcon} name="Area" value={area} options={AREAS} onChange={(value) => onChange("area", value)} />
      <Pick plain icon={CreditCardIcon} name="Payment" value={payment} options={PAYMENTS} onChange={(value) => onChange("payment", value)} />
      <Pick plain icon={CalendarDaysIcon} name="Ordered" value={days} options={PLACED} onChange={(value) => onChange("days", value)} />
      {!!(q || vendor || area || payment || days) && <button type="button" className={list.clear} onClick={onClear}><RotateCcwIcon aria-hidden="true" /> Clear filters</button>}
    </div>
  );
}
