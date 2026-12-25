/**
 * AreaCoverage: orders waiting and riders in each region, the regions without a rider first, beside the riders on the
 * Delivery Partners page. Module: pages/admin/delivery. Tapping a region shows only its riders; tapping again, everyone.
 * Props: areas (every region, from the overview), chosen, onChoose(region or "").
 */
import { MapPinnedIcon } from "lucide-react";
import type { AreaNeed } from "../../../frontApisRoute/delivery";
import { areasInUse } from "../lib/deliveryPage";
import { plural } from "../lib/format";
import side from "./delivery.module.css";
import styles from "./people.module.css";

export default function AreaCoverage({ areas, chosen, onChoose }: { areas: AreaNeed[]; chosen: string; onChoose: (region: string) => void }) {
  const used = areasInUse(areas);
  if (!used.length) return null;
  return (
    <section className={side.side} aria-labelledby="areas-title">
      <h2 id="areas-title"><MapPinnedIcon aria-hidden="true" />Where riders are needed</h2>
      <ul className={styles.areas}>{used.map(({ region, waiting, riders }) => (
        <li key={region}><button type="button" aria-pressed={chosen === region} data-need={(waiting > 0 && !riders) || undefined} onClick={() => onChoose(chosen === region ? "" : region)}>
          <span><b>{region}</b><small>{waiting ? `${plural(waiting, "order")} waiting` : "No order waiting"}</small></span>
          <em>{riders ? plural(riders, "rider") : "No rider"}</em></button></li>))}</ul>
    </section>
  );
}
