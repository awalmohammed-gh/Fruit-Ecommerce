/**
 * OrderFilters: the search box and the four filters above the orders table. Module: pages/admin/orders.
 * Props: filters (from the address), sellers (those that have orders), onChange(key, value), onClear.
 * Each filter is a real select with its name and choice written over it, so phones and keyboards use their own picker.
 */
import { CalendarDaysIcon, ChevronDownIcon, CreditCardIcon, RotateCcwIcon, StoreIcon, TruckIcon, type LucideIcon } from "lucide-react";
import { SearchInput } from "../../../components/admin/Filters";
import { DATES, DELIVERIES, PAYMENTS, type filtersFrom } from "../lib/orderPage";
import styles from "./orders.module.css";

/** One filter. `plain` leaves out the name, for choices that say it themselves ("All Vendors"). */
export function Pick({ icon: Icon, name, plain = false, value, options, onChange }: { icon: LucideIcon; name: string; plain?: boolean; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <div className={styles.pick} data-on={value ? "" : undefined}>
      <Icon aria-hidden="true" />
      <span aria-hidden="true">{!plain && `${name}: `}<b>{options.find((option) => option.value === value)?.label ?? "Chosen"}</b></span>
      <ChevronDownIcon aria-hidden="true" />
      <select aria-label={name} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  );
}

interface Props { filters: ReturnType<typeof filtersFrom>; sellers: { _id: string; name: string }[]; onChange: (key: string, value: string) => void; onClear: () => void }

export default function OrderFilters({ filters, sellers, onChange, onClear }: Props) {
  const { q, payment, vendor, delivery, days } = filters;
  return (
    <div className={styles.filters}>
      <SearchInput label="Search orders" placeholder="Search by order ID, customer, vendor or phone" value={q} onChange={(value) => onChange("q", value)} />
      <Pick icon={CreditCardIcon} name="Payment" value={payment} options={PAYMENTS} onChange={(value) => onChange("payment", value)} />
      <Pick icon={StoreIcon} name="Vendor" value={vendor} options={[{ value: "", label: "All vendors" }, ...sellers.map(({ _id, name }) => ({ value: _id, label: name }))]} onChange={(value) => onChange("vendor", value)} />
      <Pick icon={TruckIcon} name="Delivery" value={delivery} options={DELIVERIES} onChange={(value) => onChange("delivery", value)} />
      <Pick icon={CalendarDaysIcon} name="Date" value={days} options={DATES} onChange={(value) => onChange("days", value)} />
      {!!(q || payment || vendor || delivery || days) && <button type="button" className={styles.clear} onClick={onClear}><RotateCcwIcon aria-hidden="true" /> Clear filters</button>}
    </div>
  );
}
