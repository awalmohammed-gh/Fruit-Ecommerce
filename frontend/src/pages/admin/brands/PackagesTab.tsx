/**
 * The Packages and Settings tabs of Admin → Brand Advertising. Packages: what a brand can choose on the request page, each
 * with its places, days and price. Settings: the price of a picture GreenFarm designs, and how many adverts may share a
 * place at a time. The server keeps them together, so either tab saves everything and leaves the other part as it was.
 * Module: pages/admin/brands. Everyone in marketing sees it; only the Super Admin can save (the server checks too).
 * Without a price the request page says "We send you the price". A change never touches requests or adverts already made.
 * Props: part (which tab), settings, onChanged.
 */
import { useState } from "react";
import { NumberField, TextField } from "../../../components/admin/FormDialog";
import Panel from "../../../components/admin/Panel";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { BRAND_PLACES, brandsApi, type BrandPackage, type BrandPlace, type BrandSettings } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";
import { date } from "../lib/format";
import styles from "./brands.module.css";

type Row = Omit<BrandPackage, "days" | "price"> & { days: string; price: string };
const ROOM = Array.from({ length: 10 }, (_, index) => index + 1);

export default function PackagesTab({ part, settings, onChanged }: { part: "packages" | "settings"; settings: BrandSettings; onChanged: () => void }) {
  const owner = useAdminAuth().admin?.platformRole === "super-admin";
  const [rows, setRows] = useState<Row[]>(() => settings.packages.map((row) => ({ ...row, days: String(row.days), price: row.price ? String(row.price) : "" })));
  const [designFee, setDesignFee] = useState(settings.designFee ? String(settings.designFee) : "");
  const [room, setRoom] = useState(settings.room);
  const { busy, error, submit } = useSubmit("Unable to save the packages");
  const locked = !owner || busy, packages = part === "packages";
  const set = (key: string, patch: Partial<Row>) => setRows((previous) => previous.map((row) => row.key === key ? { ...row, ...patch } : row));
  const toggle = (row: Row, place: BrandPlace) => set(row.key, { places: BRAND_PLACES.map(({ value }) => value).filter((value) => value === place ? !row.places.includes(value) : row.places.includes(value)) });
  // At most one package has the badge, so giving it to one takes it from the others.
  const recommend = (chosen: Row) => setRows((previous) => previous.map((row) => ({ ...row, recommended: row.key === chosen.key && !chosen.recommended })));
  // The server saves both parts at once and says "Packages saved"; on Settings the message names what was changed.
  const save = () => submit(async () => {
    const saved = await brandsApi.saveSettings({ packages: rows.map((row) => ({ ...row, days: Number(row.days), price: Number(row.price || 0) })), designFee: Number(designFee || 0), room });
    return packages ? saved : { message: "Settings saved" };
  }, onChanged);
  return (
    <Panel title={packages ? "Packages" : "Settings"} description={`${packages ? "Brands choose one of these on the request page." : "The design price, and how many adverts can share a place."} A change never touches a request or an advert already made.`}>
      <form className={styles.prices} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {!owner && <Notice tone="info">Only the Super Admin can change {packages ? "the packages" : "these settings"}.</Notice>}
        {packages && rows.map((row) => (
          <fieldset key={row.key} className={styles.priceRow} disabled={locked}>
            <legend className={styles.requestName}>{row.name || "Package"}</legend>
            <div className={styles.checks}>
              <label className={styles.check}><input type="checkbox" checked={row.active} onChange={() => set(row.key, { active: !row.active })} /> Offered to brands</label>
              <label className={styles.check}><input type="checkbox" checked={!!row.recommended} onChange={() => recommend(row)} /> Recommended</label>
            </div>
            <div className={styles.three}>
              <TextField label="Name" value={row.name} onChange={(name) => set(row.key, { name })} max={30} disabled={locked} />
              <NumberField label="Number of days" unit="days" value={row.days} onChange={(days) => set(row.key, { days })} disabled={locked} />
              <NumberField label="Price for all the days" unit="GHS" value={row.price} onChange={(price) => set(row.key, { price })} disabled={locked} hint={Number(row.price) > 0 ? undefined : "Empty: the page says “We send you the price”."} />
            </div>
            <div className={styles.checks} role="group" aria-label={`Where ${row.name} is shown`}>
              {BRAND_PLACES.map(({ value, label }) => <label key={value} className={styles.check}><input type="checkbox" checked={row.places.includes(value)} onChange={() => toggle(row, value)} /> {label}</label>)}
            </div>
          </fieldset>
        ))}
        {!packages && <><fieldset className={styles.priceRow} disabled={locked}>
          <legend className={styles.requestName}>GreenFarm designs the picture</legend>
          <NumberField label="Extra price" unit="GHS" value={designFee} onChange={setDesignFee} disabled={locked} hint="Added when a brand has no picture and asks us to make it. It is not charged again on a renewal." />
        </fieldset>
        <fieldset className={styles.priceRow} disabled={locked}>
          <legend className={styles.requestName}>Adverts at the same time</legend>
          <p className={ui.cellSecondary}>They take turns. When a place is full, brands must choose another start or package.</p>
          <div className={styles.three}>
            {BRAND_PLACES.map(({ value, label }) => (
              <div key={value} className={ui.field}>
                <label className={ui.label} htmlFor={`brand-room-${value}`}>{label}</label>
                <select id={`brand-room-${value}`} className={ui.select} value={room[value]} onChange={(event) => setRoom((previous) => ({ ...previous, [value]: Number(event.target.value) }))}>
                  {ROOM.map((count) => <option key={count} value={count}>{count}</option>)}
                </select>
              </div>
            ))}
          </div>
        </fieldset></>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className={styles.buttons}>
          {owner && <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={busy}>{busy ? "Saving…" : packages ? "Save packages" : "Save settings"}</button>}
          {settings.updatedAt && <span className={ui.cellSecondary}>Last saved {date(settings.updatedAt, true)} by {settings.updatedBy}</span>}
        </div>
      </form>
    </Panel>
  );
}
