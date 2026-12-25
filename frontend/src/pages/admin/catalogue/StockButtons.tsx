/** StockButtons: the buttons at the top of both stock pages: the low-stock limit, which opens its setting, and Export. Module: pages/admin/catalogue. */
import { Link } from "react-router-dom";
import { DownloadIcon, LoaderCircleIcon, SlidersHorizontalIcon } from "lucide-react";
import { number } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";

export default function StockButtons({ limit, exporting, none, onExport }: { limit: number; exporting: boolean; none: boolean; onExport: () => void }) {
  return (
    <>
      <Link to="/admin/settings?section=preferences" className={`${ui.button} ${ui.secondary}`}><SlidersHorizontalIcon aria-hidden="true" /> Low is under {number(limit)}</Link>
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onExport} disabled={exporting || none}>
        {exporting ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />} Export
      </button>
    </>
  );
}
