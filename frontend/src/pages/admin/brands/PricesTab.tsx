/**
 * The Prices tab of Admin → Brand Adverts: what a day costs in each place and how many adverts may share it at a time.
 * Module: pages/admin/brands. Everyone in marketing sees it; only the Super Admin can save (the server checks too).
 * A place without a price says "We send you the price" on the request page. New prices never change requests or
 * campaigns already made. Props: settings, onChanged.
 */
import { useState } from "react";
import { NumberField } from "../../../components/admin/FormDialog";
import Panel from "../../../components/admin/Panel";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { BRAND_PLACES, brandsApi, type BrandPlace, type BrandSettings } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";
import { cedis } from "../../../utils/brandTimes";
import toast from "../../../components/toast/toast";
import { date } from "../lib/format";
import styles from "./brands.module.css";

type Row = { price: string; room: string };
const ROOM = Array.from({ length: 10 }, (_, index) => index + 1);
const numbers = (rows: Record<BrandPlace, Row>, key: keyof Row) => Object.fromEntries(BRAND_PLACES.map(({ value }) => [value, Number(rows[value][key] || 0)])) as Record<BrandPlace, number>;

export default function PricesTab({ settings, onChanged }: { settings: BrandSettings; onChanged: () => void }) {
  const owner = useAdminAuth().admin?.platformRole === "super-admin";
  const [rows, setRows] = useState(() => Object.fromEntries(BRAND_PLACES.map(({ value }) => [value, { price: settings.prices[value] ? String(settings.prices[value]) : "", room: String(settings.room[value]) }])) as Record<BrandPlace, Row>);
  const { busy, error, submit } = useSubmit("Unable to save the prices");
  const set = (place: BrandPlace, patch: Partial<Row>) => setRows((previous) => ({ ...previous, [place]: { ...previous[place], ...patch } }));
  const save = () => submit(() => brandsApi.saveSettings({ prices: numbers(rows, "price"), room: numbers(rows, "room") }), () => { toast.success("Prices saved"); onChanged(); });
  return (
    <Panel title="Prices" description="Brands see these on the request page. A new price never changes a request or an advert already made.">
      <form className={styles.prices} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {!owner && <Notice tone="info">Only the Super Admin can change the prices.</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        {BRAND_PLACES.map(({ value, label, hint }) => (
          <fieldset key={value} className={styles.priceRow} disabled={!owner || busy}>
            <legend className={styles.requestName}>{label}</legend>
            <p className={ui.cellSecondary}>{hint}</p>
            <div className={ui.formGrid}>
              <NumberField label="Price for one day" unit="GHS" value={rows[value].price} onChange={(price) => set(value, { price })} disabled={!owner || busy}
                hint={Number(rows[value].price) > 0 ? `7 days cost ${cedis(Math.round(Number(rows[value].price) * 700) / 100)}.` : "Empty: the page says “We send you the price”."} />
              <div className={ui.field}>
                <label className={ui.label} htmlFor={`brand-room-${value}`}>Adverts at the same time</label>
                <select id={`brand-room-${value}`} className={ui.select} value={rows[value].room} onChange={(event) => set(value, { room: event.target.value })}>
                  {ROOM.map((count) => <option key={count} value={count}>{count}</option>)}
                </select>
                <span className={ui.hint}>They take turns. When it is full, brands must choose other days.</span>
              </div>
            </div>
          </fieldset>
        ))}
        <div className={styles.buttons}>
          {owner && <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={busy}>{busy ? "Saving…" : "Save prices"}</button>}
          {settings.updatedAt && <span className={ui.cellSecondary}>Last saved {date(settings.updatedAt, true)} by {settings.updatedBy}</span>}
        </div>
      </form>
    </Panel>
  );
}
