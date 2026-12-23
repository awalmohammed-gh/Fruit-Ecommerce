/**
 * CampaignPages: "Showing 1–10 of 24 campaigns" and the numbered pages under the campaigns list.
 * Module: pages/admin/brands. Parent: CampaignsTab.tsx, which has the whole list, so a page is shown at once.
 * Props: page, pages, total, size (rows on a page), onChange. No state, no requests.
 */
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { pageList } from "../../../components/vendor/storeLinks";
import { number, plural } from "../lib/format";
import styles from "./brandPage.module.css";

export default function CampaignPages({ page, pages, total, size, onChange }: { page: number; pages: number; total: number; size: number; onChange: (page: number) => void }) {
  if (!total) return null;
  return (
    <nav className={styles.pages} aria-label="Campaign pages">
      <span>Showing {number((page - 1) * size + 1)}–{number(Math.min(page * size, total))} of {plural(total, "campaign")}</span>
      {pages > 1 && <div>
        <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => onChange(page - 1)}><ChevronLeftIcon aria-hidden="true" /></button>
        {pageList(page, pages).map((item, index) => item === null ? <span key={`gap-${index}`} aria-hidden="true">…</span>
          : <button key={item} type="button" aria-label={`Page ${item}`} aria-current={item === page ? "page" : undefined} onClick={() => onChange(item)}>{item}</button>)}
        <button type="button" aria-label="Next page" disabled={page === pages} onClick={() => onChange(page + 1)}><ChevronRightIcon aria-hidden="true" /></button>
      </div>}
    </nav>
  );
}
