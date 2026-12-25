/**
 * CampaignFilters: search, status, placement, date range and order of the campaigns, in one row. Module:
 * pages/admin/promotions. Each list says what it is for ("Status: All statuses"). Props: filters (from the address) and
 * onChange(key, value); onClear shows once something narrows the list. No requests.
 */
import { CalendarIcon, ChevronDownIcon, XIcon, type LucideIcon } from "lucide-react";
import { SearchInput } from "../../../components/admin/Filters";
import type { CampaignQuery } from "../../../frontApisRoute/promotions";
import { isFiltered, PLACE_OPTIONS, RANGE_OPTIONS, SORT_OPTIONS, STATUS_OPTIONS } from "../lib/promotionPage";
import styles from "./promotions.module.css";

function Filter({ label, value, options, icon: Icon, onChange }: { label: string; value: string; options: { value: string; label: string }[]; icon?: LucideIcon; onChange: (value: string) => void }) {
  return (
    <label className={styles.filter} data-on={value ? true : undefined}>
      {Icon && <Icon aria-hidden="true" />}
      <span>{label}:</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDownIcon aria-hidden="true" />
    </label>
  );
}

export default function CampaignFilters({ filters, onChange, onClear }: { filters: CampaignQuery; onChange: (key: keyof CampaignQuery, value: string) => void; onClear: () => void }) {
  return (
    <section className={styles.filters} aria-label="Find campaigns">
      <SearchInput value={filters.q} onChange={(q) => onChange("q", q)} placeholder="Search campaigns…" label="Search campaigns" />
      <Filter label="Status" value={filters.status} options={STATUS_OPTIONS} onChange={(value) => onChange("status", value)} />
      <Filter label="Placement" value={filters.placement} options={PLACE_OPTIONS} onChange={(value) => onChange("placement", value)} />
      <Filter label="Date range" icon={CalendarIcon} value={filters.range} options={RANGE_OPTIONS} onChange={(value) => onChange("range", value)} />
      <Filter label="Sort" value={filters.sort} options={SORT_OPTIONS} onChange={(value) => onChange("sort", value)} />
      {isFiltered(filters) && <button type="button" className={styles.clear} onClick={onClear}><XIcon aria-hidden="true" /> Clear</button>}
    </section>
  );
}
