/**
 * Admin "Promotions" page (/admin/marketplace/promotions, Phase 10 step 5): marketplace campaigns built on the
 * discounts sellers already set. Module: marketplace curation (platform side).
 *
 * Two views on one route, chosen by ?campaign= in the URL:
 * - the list (no parameter): every campaign with its state, dates, contents and how many listings shoppers see;
 * - the editor (?campaign=new, or a campaign ID): name, address, headline and banner, dates, and contents (picked
 *   products in order, or a category with a minimum discount), with a preview of what shoppers see, the history,
 *   and the Publish, End and Delete actions.
 *
 * State: the URL parameter; in CampaignEditor the form being edited (reset whenever a saved version loads), the
 * busy action, whether a save hit another admin's change (stale), the banner upload flag and the open confirmation.
 * Hooks: useSearchParams, useResource (the list, the campaign, the picker's search), useAdminAuth,
 * useStoreCategories. API calls: promotionsAdminApi (list, get, create, save, publish, end, remove), productsApi.list
 * for the picker (on-sale public listings only), and the shared content image upload in ImageField.
 * Loading, error and empty states: a loading state and an error with retry for the list and the campaign, empty
 * messages for no campaigns and no picks, the picker's searching, no-match and retry messages, and form errors in
 * place. A change that clashes with another admin's (409) says so and offers to reload.
 *
 * Security: display only. The server checks marketplace:manage on every call, checks every product and category
 * again, refuses a pick that isn't live or has no discount of its own, and records the signed-in admin in the
 * history. Nothing here can change a price: prices are shown read-only, and sellers are told when a listing is
 * included. Not reusable elsewhere; the parts below are internal to this page.
 */
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, BadgePercentIcon, CalendarIcon, ExternalLinkIcon, HistoryIcon, MegaphoneIcon,
  PackageIcon, PlusIcon, XIcon,
} from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Thumb from "../../components/admin/Thumb";
import Badge, { type Tone } from "../../components/admin/Badge";
import { ConfirmDialog } from "../../components/admin/Modal";
import { SearchInput, Segmented, Select } from "../../components/admin/Filters";
import { EmptyState, ErrorState, LoadingState, Notice } from "../../components/admin/States";
import { TextField } from "./settings/fields";
import ImageField from "./settings/ImageField";
import { ApiError } from "../../frontApisRoute/client";
import { adminCan } from "../../frontApisRoute/auth";
import { productsApi } from "../../frontApisRoute/products";
import {
  promotionsAdminApi, type CampaignDetail, type CampaignInput, type CampaignPick, type CampaignState, type CampaignSummary,
} from "../../frontApisRoute/promotions";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { campaignSlug, formProblems, fromLocalInput, localInput } from "../../utils/promotions";
import { productPath, promotionPath } from "../../utils/links";
import { date, money } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminPromotions.module.css";

const STATE: Record<CampaignState, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "info" },
  running: { label: "Running", tone: "success" },
  ended: { label: "Ended", tone: "neutral" },
};
const ACTION = { created: "Created", edited: "Edited", published: "Published", ended: "Ended" } as const;
// Used before the first load answers; the server sends the real limits with each campaign.
const DEFAULT_LIMITS: CampaignDetail["limits"] = { products: 24, shown: 48, days: 92, minDiscount: { min: 1, max: 90 } };

const contents = (campaign: Pick<CampaignSummary, "mode" | "category" | "minDiscount" | "productCount">, nameOf: (slug: string) => string) =>
  campaign.mode === "category"
    ? `${nameOf(campaign.category)}, ${campaign.minDiscount}% off or more`
    : `${campaign.productCount} picked product${campaign.productCount === 1 ? "" : "s"}`;

/** A pick in the form: the server's entry, or a product just added from the picker. */
type Entry = CampaignPick;

interface Form extends CampaignInput { picks: Entry[] }

/** The form as the server takes it (without the display-only picks). */
const inputOf = (form: Form): CampaignInput => ({
  name: form.name, slug: form.slug, headline: form.headline, banner: form.banner, startsAt: form.startsAt, endsAt: form.endsAt,
  mode: form.mode, products: form.products, category: form.category, minDiscount: form.minDiscount,
});

function initialForm(detail: CampaignDetail | null): Form {
  if (!detail) {
    const start = new Date();
    start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 7 * 86_400_000);
    return {
      name: "", slug: "", headline: "", banner: "", startsAt: start.toISOString(), endsAt: end.toISOString(),
      mode: "products", products: [], picks: [], category: "", minDiscount: 10,
    };
  }
  const { campaign } = detail;
  return {
    name: campaign.name, slug: campaign.slug, headline: campaign.headline, banner: campaign.banner,
    startsAt: campaign.startsAt, endsAt: campaign.endsAt, mode: campaign.mode,
    products: campaign.products.map((pick) => pick._id), picks: campaign.products,
    category: campaign.category, minDiscount: campaign.minDiscount ?? 10,
  };
}

const sameForm = (a: Form, b: Form) => JSON.stringify(inputOf(a)) === JSON.stringify(inputOf(b));

function moved<T>(list: T[], index: number, step: -1 | 1) {
  const next = [...list];
  [next[index], next[index + step]] = [next[index + step]!, next[index]!];
  return next;
}

/* ---------------------------------------------------------------- list */

function CampaignList({ onOpen }: { onOpen: (id: string) => void }) {
  const list = useResource("admin-promotions", promotionsAdminApi.list);
  const { nameOf } = useStoreCategories();
  if (list.error && !list.data) return <ErrorState message={list.error} onRetry={list.reload} />;
  if (!list.data) return <LoadingState label="Loading the campaigns" />;
  if (!list.data.campaigns.length) {
    return (
      <Panel>
        <EmptyState icon={MegaphoneIcon} title="No campaigns yet"
          text="A campaign gathers listings that are already on sale under one name, banner and page. Start with “New campaign”." />
      </Panel>
    );
  }
  return (
    <Panel flush>
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr><th scope="col">Campaign</th><th scope="col">State</th><th scope="col">Dates</th><th scope="col">Contents</th><th scope="col" className={ui.alignRight}>Shown now</th></tr>
          </thead>
          <tbody>
            {list.data.campaigns.map((campaign) => (
              <tr key={campaign._id} className={ui.clickable} onClick={() => onOpen(campaign._id)}>
                <td>
                  <button type="button" className={styles.linkButton} onClick={(event) => { event.stopPropagation(); onOpen(campaign._id); }}>
                    {campaign.name}
                  </button>
                  <span className={styles.meta}>{promotionPath(campaign.slug)}</span>
                </td>
                <td><Badge tone={STATE[campaign.state].tone}>{STATE[campaign.state].label}</Badge></td>
                <td className={styles.nowrap}>{date(campaign.startsAt)} – {date(campaign.endsAt)}</td>
                <td>{contents(campaign, nameOf)}</td>
                <td className={ui.alignRight}>{campaign.state === "ended" ? "—" : campaign.shown ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/* ---------------------------------------------------------------- editor parts */

function PickRow({ pick, index, total, onMove, onRemove }: {
  pick: Entry; index: number; total: number; onMove: (step: -1 | 1) => void; onRemove: () => void;
}) {
  const problems = [!pick.live && "Not live in the store", pick.live && !pick.onSale && "No discount", pick.live && pick.onSale && !pick.inStock && "Sold out"]
    .filter((problem): problem is string => Boolean(problem));
  return (
    <li className={styles.row}>
      <span className={styles.position} aria-hidden="true">{index + 1}</span>
      <Thumb src={pick.image} size={44} />
      <div className={styles.main}>
        <span className={styles.name}>{pick.name}</span>
        <span className={styles.meta}>
          {pick.seller?.name ?? "Unknown seller"} · {money(pick.price)}
          {pick.discount > 0 && <> <s>{money(pick.originalPrice)}</s> · {pick.discount}% off</>}
        </span>
        {problems.length > 0 && (
          <span className={styles.hidden}>
            <Badge tone="warning">{problems.join(", ")}</Badge> Shoppers don't see it in the campaign until this changes.
          </span>
        )}
      </div>
      <div className={styles.controls}>
        <a href={productPath(pick)} target="_blank" rel="noreferrer" className={`${ui.button} ${ui.ghost} ${ui.small}`} aria-label={`Open ${pick.name} in the store`}>
          <ExternalLinkIcon aria-hidden="true" />
        </a>
        <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move ${pick.name} up`}>
          <ArrowUpIcon aria-hidden="true" />
        </button>
        <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={index === total - 1} onClick={() => onMove(1)} aria-label={`Move ${pick.name} down`}>
          <ArrowDownIcon aria-hidden="true" />
        </button>
        <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={onRemove} aria-label={`Remove ${pick.name} from the campaign`}>
          <XIcon aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/** Searches the store's on-sale listings, the only ones a campaign can take. */
function ProductPicker({ chosen, full, limit, onAdd }: { chosen: Set<string>; full: boolean; limit: number; onAdd: (pick: Entry) => void }) {
  const [q, setQ] = useState("");
  const results = useResource(q ? `promotion-picker:${q}` : null,
    async () => (await productsApi.list({ q, onSale: true, limit: 8, view: "card" })).products);
  return (
    <div className={styles.picker}>
      <SearchInput value={q} onChange={setQ} placeholder="Search listings that are on sale…" label="Search on-sale listings to add" />
      <p className={ui.hint}>Only listings with a discount of their own appear here. Prices stay as the seller set them.</p>
      {full && <p className={ui.hint}>The campaign is full ({limit}). Remove one to add another.</p>}
      {!q ? null : results.error && !results.data ? (
        <p className={styles.status} role="alert">{results.error} <button type="button" className={styles.retry} onClick={results.reload}>Try again</button></p>
      ) : results.loading || !results.data ? (
        <p className={styles.status} role="status">Searching…</p>
      ) : results.data.length === 0 ? (
        <p className={styles.status}>No listing on sale matches “{q}”.</p>
      ) : (
        <ul className={styles.results} aria-label="On-sale listings">
          {results.data.map((product) => {
            const added = chosen.has(product._id);
            return (
              <li key={product._id} className={styles.row}>
                <Thumb src={product.image} size={36} />
                <div className={styles.main}>
                  <span className={styles.name}>{product.name}</span>
                  <span className={styles.meta}>{product.seller?.name ?? "GreenFarm"} · {money(product.price)} · {product.discount ?? 0}% off</span>
                </div>
                <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={added || full}
                  aria-label={added ? `${product.name} is already in the campaign` : `Add ${product.name}`}
                  onClick={() => onAdd({
                    _id: product._id, name: product.name, slug: product.slug ?? "", image: product.image, price: product.price,
                    originalPrice: product.originalPrice ?? product.price, discount: product.discount ?? 0,
                    seller: product.seller ? { name: product.seller.name, slug: product.seller.slug } : null,
                    live: true, onSale: true, inStock: (product.stock ?? 0) > 0,
                  })}>
                  {added ? "Added" : <><PlusIcon aria-hidden="true" /> Add</>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DateField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (iso: string) => void; disabled?: boolean }) {
  return (
    <label className={ui.field}>
      <span className={ui.label}>{label}</span>
      <input type="datetime-local" className={ui.input} value={localInput(value)} disabled={disabled}
        onChange={(event) => onChange(fromLocalInput(event.target.value))} />
    </label>
  );
}

type Confirm = "publish" | "end" | "delete" | null;

/* ---------------------------------------------------------------- editor */

function CampaignEditor({ saved, onSaved, onCreated, onDeleted, onStale }: {
  saved: CampaignDetail | null; onSaved: (detail: CampaignDetail) => void; onCreated: (id: string) => void;
  onDeleted: () => void; onStale: () => void;
}) {
  const start = initialForm(saved);
  const [form, setForm] = useState<Form>(start);
  const [busy, setBusy] = useState<"save" | Confirm>(null);
  const [stale, setStale] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [tried, setTried] = useState(false);
  const { categories } = useStoreCategories();
  const campaign = saved?.campaign ?? null;
  const limits = saved?.limits ?? DEFAULT_LIMITS;
  const state = campaign?.state ?? "draft";
  const frozen = state === "ended";
  const changed = !sameForm(form, start);
  const problems = formProblems(form, limits);
  const valid = Object.keys(problems).length === 0;
  const shownProblems = tried || campaign ? problems : {};
  const update = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const chosen = new Set(form.products);
  const setPicks = (picks: Entry[]) => update({ picks, products: picks.map((pick) => pick._id) });

  const fail = (failure: unknown, fallback: string) => {
    if (failure instanceof ApiError && failure.status === 409 && /Another admin/.test(failure.message)) setStale(true);
    toast.error(errorMessage(failure, fallback));
  };
  const input = (): CampaignInput => ({ ...inputOf(form), slug: form.slug.trim() || campaignSlug(form.name) });

  const save = async () => {
    setTried(true);
    if (!valid) return void toast.error("Check the highlighted fields");
    setBusy("save");
    try {
      if (!campaign) {
        const result = await promotionsAdminApi.create(input());
        toast.success(result.message, { description: "It stays private until you publish it." });
        onCreated(result.campaign._id);
      } else {
        const result = await promotionsAdminApi.save(campaign._id, input(), campaign.updatedAt);
        toast.success(result.message);
        onSaved(result);
      }
    } catch (failure) {
      fail(failure, "We couldn't save the campaign");
    } finally {
      setBusy(null);
    }
  };

  const act = async (action: Exclude<Confirm, null>) => {
    if (!campaign) return;
    setBusy(action);
    try {
      if (action === "delete") {
        const result = await promotionsAdminApi.remove(campaign._id, campaign.updatedAt);
        toast.success(result.message);
        onDeleted();
        return;
      }
      const result = await (action === "publish" ? promotionsAdminApi.publish : promotionsAdminApi.end)(campaign._id, campaign.updatedAt);
      toast.success(result.message);
      setConfirm(null);
      onSaved(result);
    } catch (failure) {
      setConfirm(null);
      fail(failure, action === "publish" ? "We couldn't publish the campaign" : action === "end" ? "We couldn't end the campaign" : "We couldn't delete the draft");
    } finally {
      setBusy(null);
    }
  };

  const address = form.slug.trim() || campaignSlug(form.name);
  return (
    <>
      {campaign && (
        <div className={styles.status}>
          <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>
          <span>
            {state === "draft" && "Private: shoppers and sellers see nothing until you publish."}
            {state === "scheduled" && `Published. Shoppers see it from ${date(campaign.startsAt, true)}.`}
            {state === "running" && `In the store until ${date(campaign.endsAt, true)}. ${saved!.shown} listing${saved!.shown === 1 ? "" : "s"} showing.`}
            {state === "ended" && `Ended ${date(campaign.endsAt, true)}. Kept on record; it can't change.`}
          </span>
          {state === "running" && (
            <a href={promotionPath(campaign.slug)} target="_blank" rel="noreferrer" className={`${ui.button} ${ui.ghost} ${ui.small}`}>
              <ExternalLinkIcon aria-hidden="true" /> Open in the store
            </a>
          )}
        </div>
      )}

      <Notice tone="info">
        Campaigns use the discounts sellers already set (and GreenFarm's own, for its products). A campaign never changes
        a price, and a listing leaves it on its own if its discount ends or it sells out.
      </Notice>

      <fieldset className={styles.fieldset} disabled={frozen}>
        <Panel title="Campaign" icon={MegaphoneIcon} description="The name, address and banner shoppers see.">
          <div className={styles.grid}>
            <TextField label="Name" value={form.name} max={80} onChange={(name) => update({ name })} error={shownProblems.name}
              placeholder="Harmattan Fruit Week" />
            {campaign?.published ? (
              <div className={ui.field}>
                <span className={ui.label}>Address</span>
                <span className={styles.fixed}>{promotionPath(campaign.slug)}</span>
                <span className={ui.hint}>A published campaign keeps its address, because shoppers may have the link.</span>
              </div>
            ) : (
              <TextField label="Address" value={form.slug} max={60} optional
                onChange={(slug) => update({ slug: slug.toLowerCase() })} error={shownProblems.slug}
                placeholder={campaignSlug(form.name) || "harmattan-fruit-week"}
                hint={`The page will be ${address ? promotionPath(address) : "/promotions/…"}.`} />
            )}
          </div>
          <TextField label="Headline" value={form.headline} max={200} optional multiline onChange={(headline) => update({ headline })}
            placeholder="Fresh fruit from local farms, for less" />
          <ImageField label="Banner" value={form.banner} onChange={(banner) => update({ banner })} optional onBusy={setUploading}
            recommended={{ width: 1600, height: 400 }} note="Shown across the top of the campaign page and on the home and deals pages."
            uploadedHint="Save the campaign to keep it." />
        </Panel>

        <Panel title="Dates" icon={CalendarIcon} description={`Shown in your time zone. A campaign can run for up to ${limits.days} days.`}>
          <div className={styles.grid}>
            <DateField label="Starts" value={form.startsAt} onChange={(startsAt) => update({ startsAt })} />
            <DateField label="Ends" value={form.endsAt} onChange={(endsAt) => update({ endsAt })} />
          </div>
          {shownProblems.dates && <p className={styles.error} role="alert">{shownProblems.dates}</p>}
        </Panel>

        <Panel title="Contents" icon={BadgePercentIcon}
          description={`Shoppers see up to ${limits.shown} listings: in your order for picked products, biggest discount first for a category.`}>
          <Segmented label="What the campaign contains" value={form.mode} onChange={(mode) => update({ mode })}
            options={[{ value: "products", label: "Picked products" }, { value: "category", label: "Category sale" }]} />
          {form.mode === "products" ? (
            <>
              {form.picks.length ? (
                <ol className={styles.list}>
                  {form.picks.map((pick, index) => (
                    <PickRow key={pick._id} pick={pick} index={index} total={form.picks.length}
                      onMove={(step) => setPicks(moved(form.picks, index, step))}
                      onRemove={() => setPicks(form.picks.filter((entry) => entry._id !== pick._id))} />
                  ))}
                </ol>
              ) : <EmptyState icon={PackageIcon} title="No products yet" text="Search below for listings that are on sale." />}
              <ProductPicker chosen={chosen} full={form.picks.length >= limits.products} limit={limits.products}
                onAdd={(pick) => setPicks([...form.picks, pick])} />
            </>
          ) : (
            <div className={styles.grid}>
              <label className={ui.field}>
                <span className={ui.label}>Category</span>
                <Select label="Category" value={form.category} onChange={(category) => update({ category })}
                  options={[{ value: "", label: "Choose a category" }, ...categories.map((item) => ({ value: item.slug, label: item.name }))]} />
              </label>
              <label className={ui.field}>
                <span className={ui.label}>Smallest discount (%)</span>
                <input type="number" className={ui.input} min={limits.minDiscount.min} max={limits.minDiscount.max} step={1}
                  value={Number.isFinite(form.minDiscount) ? form.minDiscount : ""}
                  onChange={(event) => update({ minDiscount: event.target.value === "" ? Number.NaN : Number(event.target.value) })} />
                <span className={ui.hint}>Listings the seller has reduced by at least this much join on their own.</span>
              </label>
            </div>
          )}
          {shownProblems.contents && <p className={styles.error} role="alert">{shownProblems.contents}</p>}
        </Panel>
      </fieldset>

      {campaign && (
        <Panel title={`What shoppers see now (${saved!.shown})`} icon={PackageIcon}
          description={changed ? "This is the saved campaign. Save to see your changes here." : "The first listings, as the campaign page shows them."}>
          {saved!.preview.length ? (
            <ul className={styles.preview}>
              {saved!.preview.map((product) => (
                <li key={product._id}>
                  <Thumb src={product.image} size={56} />
                  <span className={styles.name}>{product.name}</span>
                  <span className={styles.meta}>{money(product.price)} · {product.discount ?? 0}% off</span>
                </li>
              ))}
            </ul>
          ) : <p className={styles.status}>No listing qualifies right now. Listings need a discount of their own and stock.</p>}
        </Panel>
      )}

      {campaign && (
        <Panel title="History" icon={HistoryIcon}
          description={`Who changed the campaign and when. Sellers told so far: ${campaign.notifiedCount} listing${campaign.notifiedCount === 1 ? "" : "s"} (GreenFarm's own listings need no notice).`}>
          <ol className={styles.history}>
            {campaign.history.map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                <strong>{ACTION[entry.action]}</strong> by {entry.actor} · {date(entry.at, true)}
                {entry.note && <span className={styles.meta}> — {entry.note}</span>}
              </li>
            ))}
          </ol>
        </Panel>
      )}

      {!frozen && (
        <div className={styles.footer}>
          <p className={styles.saved}>
            {campaign ? <>Last saved by {campaign.updatedBy} on {date(campaign.updatedAt, true)}.</> : "Saving creates a private draft."}
            {state === "draft" && campaign && " Publishing tells the sellers of included listings."}
          </p>
          {campaign && state === "draft" && (
            <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={busy !== null} onClick={() => setConfirm("delete")}>Delete draft</button>
          )}
          {campaign && state !== "draft" && (
            <button type="button" className={`${ui.button} ${ui.dangerOutline}`} disabled={busy !== null} onClick={() => setConfirm("end")}>
              {state === "scheduled" ? "Cancel campaign" : "End now"}
            </button>
          )}
          {stale ? (
            <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onStale}>Reload the latest version</button>
          ) : (
            <button type="button" className={`${ui.button} ${campaign && state === "draft" ? ui.secondary : ui.primary}`}
              disabled={(campaign !== null && !changed) || busy !== null || uploading} onClick={save}>
              {busy === "save" ? "Saving…" : campaign ? "Save changes" : "Save draft"}
            </button>
          )}
          {campaign && state === "draft" && (
            <button type="button" className={`${ui.button} ${ui.primary}`} disabled={changed || busy !== null || stale}
              title={changed ? "Save your changes first" : undefined} onClick={() => setConfirm("publish")}>
              Publish
            </button>
          )}
        </div>
      )}

      <ConfirmDialog open={confirm === "publish"} tone="primary" busy={busy === "publish"} confirmLabel="Publish campaign"
        title="Publish this campaign?" onClose={() => setConfirm(null)} onConfirm={() => act("publish")}
        message={<>
          Shoppers see “{form.name}” from {date(form.startsAt, true)} to {date(form.endsAt, true)}. It holds
          {" "}{saved?.shown ?? 0} listing{saved?.shown === 1 ? "" : "s"} now, and each independent seller among them gets a
          notice. Prices don't change.
        </>} />
      <ConfirmDialog open={confirm === "end"} busy={busy === "end"} confirmLabel={state === "scheduled" ? "Cancel campaign" : "End campaign"}
        title={state === "scheduled" ? "Cancel this campaign?" : "End this campaign now?"} onClose={() => setConfirm(null)} onConfirm={() => act("end")}
        message="Its page leaves the store at once. The campaign and its history stay on record, and it can't be restarted." />
      <ConfirmDialog open={confirm === "delete"} busy={busy === "delete"} confirmLabel="Delete draft" title="Delete this draft?"
        onClose={() => setConfirm(null)} onConfirm={() => act("delete")}
        message="It was never published, so no shopper or seller has seen it." />
    </>
  );
}

/** Loads the campaign (or starts a new one) and keys the editor by the saved version. */
function CampaignScreen({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const isNew = id === "new";
  const detail = useResource(isNew ? null : `admin-promotion:${id}`, () => promotionsAdminApi.get(id));
  const title = isNew ? "New campaign" : detail.data?.campaign.name ?? "Campaign";
  const back = (
    <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={onClose}><ArrowLeftIcon aria-hidden="true" /> All campaigns</button>
  );
  let body: ReactNode;
  if (isNew) {
    body = <CampaignEditor saved={null} onSaved={() => undefined} onCreated={onOpen} onDeleted={onClose} onStale={() => undefined} />;
  } else if (detail.error && !detail.data) {
    body = <ErrorState message={detail.error} onRetry={detail.reload} />;
  } else if (!detail.data) {
    body = <LoadingState label="Loading the campaign" />;
  } else {
    body = <CampaignEditor key={detail.data.campaign.updatedAt} saved={detail.data} onSaved={(next) => detail.update(() => next)}
      onCreated={onOpen} onDeleted={onClose} onStale={detail.reload} />;
  }
  return (
    <>
      <PageHeader title={title} description="Gather listings that are already on sale under one name, banner and page." actions={back} />
      {body}
    </>
  );
}

export default function AdminPromotions() {
  const { admin } = useAdminAuth();
  const allowed = adminCan(admin, "marketplace:manage");
  const [params, setParams] = useSearchParams();
  const open = params.get("campaign");
  const show = (id: string | null) => setParams(id ? { campaign: id } : {});

  return (
    <div className={styles.page}>
      {!allowed ? (
        <>
          <PageHeader title="Promotions" description="Marketplace campaigns built on sellers' own discounts." />
          <EmptyState icon={MegaphoneIcon} title="You can't manage promotions" text="This needs the marketplace permission. Ask a super admin if you need it." />
        </>
      ) : open ? (
        <CampaignScreen key={open} id={open} onClose={() => show(null)} onOpen={(id) => show(id)} />
      ) : (
        <>
          <PageHeader title="Promotions" description="Marketplace campaigns built on the discounts sellers already set. Prices never change."
            actions={<>
              <Link to="/admin/deals" className={`${ui.button} ${ui.ghost}`}>GreenFarm's own deals</Link>
              <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => show("new")}><PlusIcon aria-hidden="true" /> New campaign</button>
            </>} />
          <CampaignList onOpen={(id) => show(id)} />
        </>
      )}
    </div>
  );
}
