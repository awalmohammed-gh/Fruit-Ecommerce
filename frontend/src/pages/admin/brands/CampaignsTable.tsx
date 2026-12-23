/**
 * CampaignsTable: the campaigns list itself: picture, package, places, days, results, price and state of each one.
 * Module: pages/admin/brands. Parent: CampaignsTab.tsx. Display only.
 * Props: rows, actions (the buttons at the end of a row), empty (what to say without rows).
 * Columns marked optional are left out on tablets; the dialog shows everything.
 */
import type { ReactNode } from "react";
import { ImageIcon, LayoutGridIcon, PanelTopIcon, Rows3Icon, type LucideIcon } from "lucide-react";
import Badge, { type Tone } from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import ui from "../../../components/admin/ui.module.css";
import { CAMPAIGN_STATE, placeName, type BrandPlace, type Campaign, type PackageKey } from "../../../frontApisRoute/brands";
import { daysBetween } from "../../../utils/brandTimes";
import { sizedImage } from "../../../utils/links";
import { clicksPer100 } from "../lib/advertResults";
import { campaignDays, day } from "../lib/brandDays";
import { money, number, plural } from "../lib/format";
import styles from "./brandPage.module.css";

const PLACE_ICON: Record<BrandPlace, LucideIcon> = { "home-banner": PanelTopIcon, "home-row": Rows3Icon, category: LayoutGridIcon };
const PACKAGE_TONE: Record<PackageKey, Tone> = { starter: "info", standard: "success", premium: "deal", full: "warning" };

function PackageBadge({ campaign }: { campaign: Campaign }) {
  const key = campaign.package as PackageKey | "" | undefined;
  return key ? <Badge tone={PACKAGE_TONE[key] ?? "neutral"} dot={false}>{campaign.packageName || key}</Badge> : <span className={ui.cellSecondary}>By hand</span>;
}

/** One small icon for each place; its name shows on hover and is read out. */
function Places({ places }: { places: BrandPlace[] }) {
  return (
    <span className={styles.places}>
      {places.map((place) => { const Icon = PLACE_ICON[place]; return <span key={place} title={placeName(place)}><Icon aria-hidden="true" /><span className="sr-only">{placeName(place)}</span></span>; })}
    </span>
  );
}

const COLUMNS: Column<Campaign>[] = [
  { key: "campaign", header: "Campaign and brand", primary: true, render: (row) => (
    <div className={styles.advert}>
      {row.wideImage ? <img src={sizedImage(row.wideImage, 210)} alt="" className={styles.thumb} loading="lazy" /> : <span className={styles.thumb} />}
      <div className={ui.cellStack}><span className={ui.cellPrimary}>{row.name}</span><span className={ui.cellSecondary}>{row.brand.name}</span></div>
    </div>
  ) },
  { key: "package", header: "Package", optional: true, render: (row) => <PackageBadge campaign={row} /> },
  { key: "places", header: "Places", optional: true, render: (row) => <Places places={row.places} /> },
  { key: "days", header: "Schedule", render: (row) => (
    <div className={ui.cellStack} title={campaignDays(row)}><span className={styles.noWrap}>{day(row.startsAt)} – {day(row.endsAt)}</span><span className={ui.cellSecondary}>{plural(daysBetween(row.startsAt, row.endsAt), "day")}</span></div>
  ) },
  { key: "views", header: "Seen", align: "right", optional: true, render: (row) => <span className={ui.num}>{number(row.views)}</span> },
  { key: "clicks", header: "Clicks", align: "right", optional: true, render: (row) => <span className={ui.num}>{number(row.clicks)}</span> },
  { key: "rate", header: "Click rate", align: "right", optional: true, render: (row) => <span className={ui.num}>{row.views ? `${clicksPer100(row)}%` : "–"}</span> },
  { key: "price", header: "Price", align: "right", render: (row) => <div className={ui.cellStack}><strong className={ui.num}>{money(row.price)}</strong><span className={ui.cellSecondary}>{row.payment ? "Paid" : "Not paid"}</span></div> },
  { key: "state", header: "Status", render: (row) => <Badge tone={CAMPAIGN_STATE[row.state].tone}>{CAMPAIGN_STATE[row.state].label}</Badge> },
];

export default function CampaignsTable({ rows, actions, empty }: { rows: Campaign[]; actions: (row: Campaign) => ReactNode; empty: { title: string; text: string } }) {
  const columns: Column<Campaign>[] = [...COLUMNS, { key: "actions", header: "Actions", align: "right", render: actions }];
  return <DataTable label="Campaigns" className={styles.table} columns={columns} rows={rows} rowKey={(row) => row._id} empty={{ icon: ImageIcon, ...empty }} />;
}
