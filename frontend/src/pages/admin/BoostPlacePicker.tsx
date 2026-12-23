/**
 * BoostPlacePicker: the places where a package's boosts are shown, as cards to tick, each with a small picture of the
 * page and the boost's position in it, how many fit at a time and the rule. Module: pages/admin (Marketing).
 * Parent: BoostPackageDialog.tsx (Super Admin only). Words: utils/boostPlaces.ts. No requests; the server checks again.
 * Props: kind, value (the chosen places), onChange, homeShown (this kind's row is on the home page now), disabled.
 */
import { useId } from "react";
import ui from "../../components/admin/ui.module.css";
import type { BoostKind, BoostPlace } from "../../frontApisRoute/boosts";
import { PLACES, placesOf } from "../../utils/boostPlaces";
import styles from "./BoostPlacePicker.module.css";

/** A page in a few blocks: its top, the boost's place (in green) and what is around it. */
function PagePicture({ kind, place }: { kind: BoostKind; place: BoostPlace }) {
  if (place === "suggest") return (
    <svg className={styles.picture} viewBox="0 0 88 72" aria-hidden="true">
      <rect x="1" y="1" width="86" height="70" rx="5" className={styles.page} />
      <rect x="10" y="6" width="68" height="7" rx="3.5" className={styles.block} />
      {[18, 29, 40, 51].map((y, row) => <g key={y} className={row < 2 ? styles.boost : styles.block}><rect x="14" y={y} width="8" height="8" rx="2" /><rect x="26" y={y + 2} width={row % 2 ? 32 : 42} height="4" rx="2" /></g>)}
    </svg>
  );
  if (place === "detail") return (
    <svg className={styles.picture} viewBox="0 0 88 72" aria-hidden="true">
      <rect x="1" y="1" width="86" height="70" rx="5" className={styles.page} />
      <rect x="10" y="7" width="30" height="28" rx="3" className={styles.block} />
      {[9, 17, 25].map((y) => <rect key={y} x="46" y={y} width={y === 9 ? 32 : 22} height="4" rx="2" className={styles.block} />)}
      <rect x="10" y="41" width="26" height="4" rx="2" className={styles.block} />
      {[10, 28, 46, 64].map((x) => <rect key={x} x={x} y="49" width="14" height="16" rx="2.5" className={x === 10 ? styles.boost : styles.block} />)}
    </svg>
  );
  const own = kind === "store" && place === "home";
  const boosts = own ? [28, 46, 64] : place === "vendors" ? [10, 34, 58] : place === "vendorsearch" ? [10, 34] : place === "search" ? [10, 28] : [10, 28, 46, 64];
  const width = place === "vendors" || place === "vendorsearch" ? 20 : 14;
  const top = place === "home" ? 34 : 24;
  return (
    <svg className={styles.picture} viewBox="0 0 88 72" aria-hidden="true">
      <rect x="1" y="1" width="86" height="70" rx="5" className={styles.page} />
      <rect x="10" y="6" width={place === "search" || place === "vendorsearch" ? 68 : 26} height="5" rx="2.5" className={styles.block} />
      {place === "home" ? <rect x="10" y="15" width="68" height="14" rx="3" className={styles.block} /> : <rect x="10" y="15" width="40" height="4" rx="2" className={styles.block} />}
      {own && <circle cx="17" cy={top + 7} r="6" className={styles.boost} />}
      {boosts.map((x) => <rect key={x} x={x} y={top} width={width} height="14" rx="2.5" className={styles.boost} />)}
      {[10, 28, 46, 64].map((x) => <rect key={x} x={x} y={top + 20} width="14" height={place === "home" ? 11 : 20} rx="2.5" className={styles.block} />)}
    </svg>
  );
}

interface BoostPlacePickerProps { kind: BoostKind; value: BoostPlace[]; onChange: (places: BoostPlace[]) => void; homeShown: boolean; disabled: boolean }

export default function BoostPlacePicker({ kind, value, onChange, homeShown, disabled }: BoostPlacePickerProps) {
  const id = useId();
  const toggle = (place: BoostPlace, on: boolean) => {
    const next = value.filter((entry) => entry !== place);
    // An empty list means "not chosen" to placesOf, so it is never asked about one.
    onChange(on ? placesOf(kind, [...next, place]) : next);
  };
  return (
    <fieldset className={styles.picker} aria-describedby={`${id}-hint`}>
      <legend className={ui.label}>Where it is shown</legend>
      <div className={styles.cards}>
        {PLACES[kind].map(({ place, name, where, most, rule }) => {
          const checked = value.includes(place);
          return (
            <label key={place} className={styles.card} data-checked={checked || undefined} data-disabled={disabled || undefined}>
              <input type="checkbox" checked={checked} disabled={disabled} aria-describedby={`${id}-${place}`} onChange={(event) => toggle(place, event.target.checked)} />
              <PagePicture kind={kind} place={place} />
              <span className={styles.text}>
                <span className={styles.name}>{name}</span>
                <span id={`${id}-${place}`} className={styles.about}>
                  <span>{where}.</span> <span>{most}.</span> <span>{rule}.</span>
                  {place === "home" && !homeShown && <strong> Hidden on your home page now: plans with it can't be bought.</strong>}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      <span id={`${id}-hint`} className={ui.hint}>Choose at least one. Always marked Sponsored. A change is only for new boosts.</span>
    </fieldset>
  );
}
