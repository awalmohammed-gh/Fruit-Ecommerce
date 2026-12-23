/**
 * PackageRow: one boost package on the admin Boosts page: its name, price, days, the places it is shown and how many
 * were sold. Module: pages/admin (Marketing). Parent: BoostPackages.tsx. No state, no requests.
 * Props: kind, pack, sold, controls (the Super Admin's buttons; without them the row is only for reading).
 */
import {
  ArrowDownIcon, ArrowUpIcon, CalendarDaysIcon, HouseIcon, LayoutGridIcon, PackageIcon, PencilIcon, SearchIcon, StoreIcon, TagIcon, TextSearchIcon,
  Trash2Icon, type LucideIcon,
} from "lucide-react";
import Badge from "../../../components/admin/Badge";
import ui from "../../../components/admin/ui.module.css";
import type { BoostKind, BoostPackage, BoostPlace } from "../../../frontApisRoute/boosts";
import { PLACES, placesOf } from "../../../utils/boostPlaces";
import { money, number, plural } from "../lib/format";
import styles from "./boosts.module.css";

const PLACE_ICONS: Record<BoostPlace, LucideIcon> = {
  home: HouseIcon, category: LayoutGridIcon, search: SearchIcon, detail: PackageIcon, suggest: TextSearchIcon, vendors: StoreIcon, vendorsearch: SearchIcon,
};

export interface PackageControls {
  busy: boolean; isFirst: boolean; isLast: boolean;
  onMove: (by: -1 | 1) => void; onSale: (active: boolean) => void; onEdit: () => void; onDelete: () => void;
}
interface PackageRowProps { kind: BoostKind; pack: BoostPackage; sold: number; controls?: PackageControls }

export default function PackageRow({ kind, pack, sold, controls }: PackageRowProps) {
  const onSale = pack.active !== false;
  const included = placesOf(kind, pack.places);
  return (
    <li className={styles.package} data-off={!onSale || undefined} data-readonly={!controls || undefined}>
      {controls && <div className={styles.move}>
        <button type="button" className={ui.iconButton} title="Move up" aria-label={`Move ${pack.name} up`} disabled={controls.busy || controls.isFirst} onClick={() => controls.onMove(-1)}><ArrowUpIcon aria-hidden="true" /></button>
        <button type="button" className={ui.iconButton} title="Move down" aria-label={`Move ${pack.name} down`} disabled={controls.busy || controls.isLast} onClick={() => controls.onMove(1)}><ArrowDownIcon aria-hidden="true" /></button>
      </div>}
      <div className={styles.packageMain}>
        <h3>{pack.name} {pack.recommended && <Badge tone="success">Recommended</Badge>}</h3>
        {pack.description && <p>{pack.description}</p>}
        <div className={styles.chips}>
          <span className={styles.price}><TagIcon aria-hidden="true" /> {money(pack.price)}</span>
          <span className={styles.days}><CalendarDaysIcon aria-hidden="true" /> {plural(pack.days, "day")}</span>
        </div>
      </div>
      <div className={styles.packagePlaces}>
        <span className={styles.smallLabel}>Where it is shown</span>
        <ul className={styles.chips}>
          {PLACES[kind].filter(({ place }) => included.includes(place)).map(({ place, name, where }) => {
            const Icon = PLACE_ICONS[place];
            return <li key={place} className={styles.place} title={`${where}.`}><Icon aria-hidden="true" /> {name}</li>;
          })}
        </ul>
      </div>
      <div className={styles.packageFact}><span className={styles.smallLabel}>Sold</span><b>{number(sold)}</b></div>
      {controls ? <label className={styles.packageFact}>
        <span className={styles.smallLabel}>{onSale ? "On sale" : "Not on sale"}</span>
        <input type="checkbox" role="switch" className={ui.switch} aria-label={`${pack.name} on sale`} checked={onSale} disabled={controls.busy} onChange={(event) => controls.onSale(event.target.checked)} />
      </label> : <div className={styles.packageFact}><Badge tone={onSale ? "success" : "neutral"}>{onSale ? "On sale" : "Not on sale"}</Badge></div>}
      {controls && <div className={styles.packageActions}>
        <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={controls.busy} aria-label={`Edit ${pack.name}`} onClick={controls.onEdit}><PencilIcon aria-hidden="true" /> Edit</button>
        <button type="button" className={`${ui.button} ${ui.dangerOutline}`} disabled={controls.busy} aria-label={`Delete ${pack.name}`} onClick={controls.onDelete}><Trash2Icon aria-hidden="true" /> Delete</button>
      </div>}
    </li>
  );
}
