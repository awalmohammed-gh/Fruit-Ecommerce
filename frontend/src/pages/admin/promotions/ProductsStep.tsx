/**
 * ProductsStep: step 2 of the campaign form: products picked one by one, in the order shoppers see them, or everything in a
 * category with a big enough discount. Module: pages/admin/promotions. Props: form, update, problem (to show), limits and
 * holding (what shoppers would see now, useHolding.ts). Prices are shown, never changed.
 */
import { ArrowDownIcon, ArrowUpIcon, LayoutGridIcon, LoaderCircleIcon, MousePointerClickIcon, XIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import Choices from "../../../components/admin/Choices";
import Thumb from "../../../components/admin/Thumb";
import type { CampaignDetail, CampaignPick } from "../../../frontApisRoute/promotions";
import { productsApi } from "../../../frontApisRoute/products";
import { useResource } from "../../../hooks/useResource";
import { useStoreCategories } from "../../../hooks/useStoreCategories";
import { money, plural } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import { hiddenBecause, moved, type CampaignForm, type UpdateForm } from "./campaignForm";
import ProductPicker from "./ProductPicker";
import type { Holding } from "./useHolding";
import styles from "./editor.module.css";

const WAYS = [
  { mode: "products", title: "Pick products", text: "Choose each product and its place on the page.", icon: MousePointerClickIcon },
  { mode: "category", title: "A whole category", text: "Everything in it with a big enough discount, also products reduced later.", icon: LayoutGridIcon },
] as const;
const DISCOUNTS = [10, 20, 30, 50];

function PickList({ picks, onChange }: { picks: CampaignPick[]; onChange: (picks: CampaignPick[]) => void }) {
  return (
    <ol className={styles.picks}>
      {picks.map((pick, index) => {
        const hidden = hiddenBecause(pick);
        return (
          <li key={pick._id}>
            <span className={styles.position}>{index + 1}</span>
            <Thumb src={pick.image} size={44} />
            <div>
              <b>{pick.name}</b>
              <small>{pick.seller?.name ?? "Unknown seller"} · {money(pick.price)}{pick.discount > 0 && ` · ${pick.discount}% off`}</small>
              {hidden && <span className={styles.hidden}><Badge tone="warning">{hidden}</Badge> Shoppers don't see it until this changes.</span>}
            </div>
            <span className={styles.pickButtons}>
              <button type="button" className={ui.iconButton} disabled={index === 0} onClick={() => onChange(moved(picks, index, -1))} aria-label={`Move ${pick.name} up`}><ArrowUpIcon aria-hidden="true" /></button>
              <button type="button" className={ui.iconButton} disabled={index === picks.length - 1} onClick={() => onChange(moved(picks, index, 1))} aria-label={`Move ${pick.name} down`}><ArrowDownIcon aria-hidden="true" /></button>
              <button type="button" className={ui.iconButton} onClick={() => onChange(picks.filter(({ _id }) => _id !== pick._id))} aria-label={`Remove ${pick.name}`}><XIcon aria-hidden="true" /></button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function CategoryRule({ form, update, limits, holding }: { form: CampaignForm; update: UpdateForm; limits: CampaignDetail["limits"]; holding: Holding }) {
  const { categories, data } = useStoreCategories();
  const offers = useResource("campaign-offers", productsApi.offerSummary).data?.categories;
  const { min, max } = limits.minDiscount, valid = form.minDiscount >= min;
  return (
    <>
      <div className={ui.field}>
        <span id="campaign-category-label" className={ui.label}>Category</span>
        <Choices control={{ id: "campaign-category" }} cards value={form.category} onChange={(category) => update({ category })} empty={data ? "No categories yet" : "Loading the categories…"}
          groups={[{ choices: categories.map(({ slug, name, image }) => ({ value: slug, label: name, photo: image ?? "", ...(offers && { hint: `${offers.find((entry) => entry.slug === slug)?.count ?? 0} on sale` }) })) }]} />
      </div>
      <div className={ui.field}>
        <label htmlFor="campaign-discount" className={ui.label}>Smallest discount</label>
        <div className={styles.discount}>
          <span className={styles.percent}><input id="campaign-discount" type="number" inputMode="numeric" className={ui.input} min={min} max={max} step={1} value={Number.isFinite(form.minDiscount) ? form.minDiscount : ""} onChange={(event) => update({ minDiscount: event.target.value === "" ? Number.NaN : Number(event.target.value) })} />%</span>
          {DISCOUNTS.map((value) => <button key={value} type="button" className={styles.chip} aria-pressed={form.minDiscount === value} onClick={() => update({ minDiscount: value })}>{value}%</button>)}
        </div>
        <span className={ui.hint}>Products their seller reduced by at least this much join on their own, and leave when the discount ends.</span>
      </div>
      {form.category && valid && (
        <div className={styles.qualify} role="status">
          {holding.loading ? <><LoaderCircleIcon className={ui.spin} aria-hidden="true" /> Looking for products…</>
            : holding.error ? <>{holding.error} <button type="button" onClick={holding.reload}>Try again</button></>
            : holding.items.length ? <><span className={styles.faces} aria-hidden="true">{holding.items.slice(0, 5).map((item) => <Thumb key={item._id} src={item.image} size={34} />)}</span><b>{plural(holding.items.length, "product")} from {plural(holding.sellers, "seller")}</b> would be in the campaign now.</>
            : "No product has this discount now. The campaign's page would be empty until one does."}
        </div>
      )}
    </>
  );
}

interface ProductsStepProps { form: CampaignForm; update: UpdateForm; problem: string | undefined; limits: CampaignDetail["limits"]; holding: Holding }

export default function ProductsStep({ form, update, problem, limits, holding }: ProductsStepProps) {
  const { picks } = form;
  const toggle = (pick: CampaignPick) => update({ picks: picks.some(({ _id }) => _id === pick._id) ? picks.filter(({ _id }) => _id !== pick._id) : [...picks, pick] });
  return (
    <>
      <div className={styles.ways} role="radiogroup" aria-label="What the campaign contains">
        {WAYS.map(({ mode, title, text, icon: Icon }) => (
          <label key={mode} data-on={form.mode === mode || undefined}>
            <input type="radio" name="campaign-mode" checked={form.mode === mode} onChange={() => update({ mode })} />
            <Icon aria-hidden="true" /><span><b>{title}</b><small>{text}</small></span>
          </label>
        ))}
      </div>
      {problem && <p className={styles.error} role="alert">{problem}</p>}
      {form.mode === "category" ? <CategoryRule form={form} update={update} limits={limits} holding={holding} /> : (
        <>
          <ProductPicker picks={picks} full={picks.length >= limits.products} onToggle={toggle} />
          <section aria-labelledby="campaign-picks">
            <h3 id="campaign-picks" className={styles.subhead}>In this campaign <span>{picks.length} of {limits.products}</span></h3>
            {picks.length ? <PickList picks={picks} onChange={(next) => update({ picks: next })} /> : <p className={styles.none}>Nothing yet. Tap the products above to add them; shoppers see them in this order.</p>}
          </section>
        </>
      )}
    </>
  );
}
