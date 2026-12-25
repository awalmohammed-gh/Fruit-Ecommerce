/**
 * CampaignList: the campaigns, each with its banner, dates, places, what it holds and how shoppers respond. Module:
 * pages/admin/promotions. Props: page (one page from the server, null while loading), filtered (something narrows the
 * list), and what the buttons do. No requests of its own; ending and deleting are asked about by the page.
 */
import { CalendarClockIcon, EyeIcon, HouseIcon, LinkIcon, MegaphoneIcon, MousePointerClickIcon, PencilIcon, SearchXIcon, ShoppingBasketIcon, SquareIcon, StoreIcon, TagIcon, Trash2Icon } from "lucide-react";
import ActionMenu, { type MenuAction } from "../../../components/admin/ActionMenu";
import Badge from "../../../components/admin/Badge";
import Pagination from "../../../components/admin/Pagination";
import { EmptyState } from "../../../components/admin/States";
import type { CampaignPage, CampaignRow } from "../../../frontApisRoute/promotions";
import { useStoreCategories } from "../../../hooks/useStoreCategories";
import { promotionPath, sizedImage } from "../../../utils/links";
import { date, number, plural } from "../lib/format";
import { openRate, PLACE_NAMES, progress, runText, STATE_NAMES } from "../lib/promotionPage";
import ui from "../../../components/admin/ui.module.css";
import { copyLink, STATE_TONES } from "./campaignState";
import styles from "./promotions.module.css";

const PLACE_ICONS = { home: HouseIcon, deals: TagIcon };

interface RowProps { campaign: CampaignRow; category: (slug: string) => string; onOpen: (id: string) => void; onRemove: (campaign: CampaignRow) => void }

function Row({ campaign, category, onOpen, onRemove }: RowProps) {
  const { _id: id, name, state, startsAt, endsAt, counts, shown, sellers } = campaign;
  const time = runText(campaign), rate = openRate(counts);
  const actions: MenuAction[] = [
    { label: state === "draft" ? "Continue editing" : state === "ended" ? "See the results" : "Results and editing", icon: PencilIcon, onSelect: () => onOpen(id) },
    ...(state === "running" ? [{ label: "View in the store", icon: StoreIcon, onSelect: () => window.open(promotionPath(campaign.slug), "_blank", "noopener") }] : []),
    ...(state === "running" || state === "scheduled" ? [{ label: "Copy the link", icon: LinkIcon, onSelect: () => void copyLink(campaign.slug) }] : []),
    ...(state === "ended" ? [] : [{ label: state === "draft" ? "Delete draft" : state === "scheduled" ? "Cancel campaign" : "End now", icon: state === "draft" ? Trash2Icon : SquareIcon, danger: true, separated: true, onSelect: () => onRemove(campaign) }]),
  ];
  return (
    <li className={styles.row} data-state={state}>
      <button type="button" className={styles.rowPicture} onClick={() => onOpen(id)} tabIndex={-1} aria-hidden="true">
        {campaign.banner ? <img src={sizedImage(campaign.banner, 480)} alt="" loading="lazy" decoding="async" /> : <MegaphoneIcon />}
      </button>
      <div className={styles.rowMain}>
        <div className={styles.rowName}><button type="button" onClick={() => onOpen(id)}>{name}</button><Badge tone={STATE_TONES[state]}>{STATE_NAMES[state]}</Badge></div>
        <p className={styles.rowDates}><CalendarClockIcon aria-hidden="true" /> {date(startsAt)} – {date(endsAt)}{time && <b> {time}</b>}</p>
        {state === "running" && <span className={styles.rowTime} aria-hidden="true"><i style={{ width: `${progress(campaign)}%` }} /></span>}
        <p className={styles.rowPlaces}>
          {campaign.placements.map((place) => { const Icon = PLACE_ICONS[place]; return <span key={place}><Icon aria-hidden="true" /> {PLACE_NAMES[place]}</span>; })}
          <span>{campaign.mode === "category" ? `${category(campaign.category)}, ${campaign.minDiscount}% off or more` : "Picked products"}</span>
        </p>
        {campaign.note && <p className={styles.rowNote} title={campaign.note}>{campaign.note}</p>}
      </div>
      <dl className={styles.rowFigures}>
        {state !== "ended" && <div><dt><ShoppingBasketIcon aria-hidden="true" /> Products</dt><dd>{number(shown)}</dd><dd>{sellers ? `from ${plural(sellers, "seller")}` : "none now"}</dd></div>}
        {(state === "running" || state === "ended") && <>
          <div><dt><EyeIcon aria-hidden="true" /> Views</dt><dd>{number(counts.views)}</dd></div>
          <div><dt><MousePointerClickIcon aria-hidden="true" /> Clicks</dt><dd>{number(counts.clicks)}</dd>{rate && <dd>{rate} of views</dd>}</div>
        </>}
        {state === "ended" && <div><dt><ShoppingBasketIcon aria-hidden="true" /> Interest</dt><dd>{number(counts.products)}</dd><dd>products opened</dd></div>}
      </dl>
      <ActionMenu label={`Actions for ${name}`} actions={actions} />
    </li>
  );
}

interface CampaignListProps { page: CampaignPage | null; loading: boolean; filtered: boolean; onOpen: (id: string) => void; onRemove: (campaign: CampaignRow) => void; onPage: (page: number) => void; onClear: () => void; onLearn: () => void }

export default function CampaignList({ page, loading, filtered, onOpen, onRemove, onPage, onClear, onLearn }: CampaignListProps) {
  const { nameOf } = useStoreCategories();
  return (
    <section className={styles.card} aria-labelledby="campaigns-heading" aria-busy={loading}>
      <header className={styles.cardHead}>
        <h2 id="campaigns-heading">Campaigns {page && <span>{number(page.pagination.total)}</span>}</h2>
        <button type="button" className={styles.learn} onClick={onLearn}>How promotions work</button>
      </header>
      {!page ? (
        <ul className={styles.rows} aria-label="Loading the campaigns">{Array.from({ length: 4 }, (_, index) => <li key={index} className={styles.rowLoading} />)}</ul>
      ) : page.campaigns.length ? (
        <ul className={`${styles.rows} ${loading ? ui.refetching : ""}`}>
          {page.campaigns.map((campaign) => <Row key={campaign._id} campaign={campaign} category={nameOf} onOpen={onOpen} onRemove={onRemove} />)}
        </ul>
      ) : (
        <EmptyState icon={SearchXIcon} title="No campaign matches" text={filtered ? "Try other words or filters." : undefined}
          action={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClear}>Show all campaigns</button>} />
      )}
      {page && page.pagination.totalPages > 1 && <Pagination page={page.pagination.page} totalPages={page.pagination.totalPages} total={page.pagination.total} pageSize={page.pagination.limit} noun="campaigns" onChange={onPage} />}
    </section>
  );
}
