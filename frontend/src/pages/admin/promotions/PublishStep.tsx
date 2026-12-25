/**
 * PublishStep: step 4 of the campaign form. Before publishing: what happens when it goes live. Afterwards: the results
 * (views, clicks, product interest), the sellers taking part, the products shoppers see now and the history. Module:
 * pages/admin/promotions. The numbers are the server's totals (backend/services/promotionCounts.ts). No requests.
 */
import { BellIcon, EyeIcon, LockIcon, MousePointerClickIcon, ShoppingBasketIcon, StoreIcon, UsersIcon } from "lucide-react";
import Thumb from "../../../components/admin/Thumb";
import type { CampaignDetail } from "../../../frontApisRoute/promotions";
import { date, money, number, plural } from "../lib/format";
import { openRate, PLACE_NAMES } from "../lib/promotionPage";
import type { CampaignForm } from "./campaignForm";
import type { Holding } from "./useHolding";
import styles from "./editor.module.css";

const ACTIONS = { created: "Created", edited: "Edited", published: "Published", ended: "Ended" } as const;

function BeforePublishing({ form, holding }: { form: CampaignForm; holding: Holding }) {
  const places = form.placements.map((place) => PLACE_NAMES[place].toLowerCase()).join(" and the ");
  const others = holding.items.some((item) => item.seller && item.seller.slug !== "greenfarm");
  return (
    <ul className={styles.after}>
      <li><StoreIcon aria-hidden="true" /><div><b>Shoppers see the banner</b><p>{places ? `On the ${places}, ` : ""}from {date(form.startsAt, true)} to {date(form.endsAt, true)}. It opens a page with {holding.loading ? "the products" : plural(holding.items.length, "product")} now.</p></div></li>
      <li><BellIcon aria-hidden="true" /><div><b>Sellers are told once</b><p>{others ? `The products come from ${plural(holding.sellers, "seller")}. Each independent one gets a notice with the campaign's name and dates.` : "No independent seller has a product in it now, so nobody is notified."}</p></div></li>
      <li><LockIcon aria-hidden="true" /><div><b>Prices stay the same</b><p>The campaign shows the discounts sellers already set. A product leaves it when its discount ends or it sells out.</p></div></li>
      <li><EyeIcon aria-hidden="true" /><div><b>Counting begins</b><p>Views, clicks and product interest appear here while it runs.</p></div></li>
    </ul>
  );
}

function Results({ saved }: { saved: CampaignDetail }) {
  const { campaign, sellers, preview, shown } = saved, { counts, state } = campaign, rate = openRate(counts);
  const figures = [
    { icon: EyeIcon, label: "Views", value: counts.views, text: "banners seen for a second" },
    { icon: MousePointerClickIcon, label: "Clicks", value: counts.clicks, text: rate ? `${rate} of the views` : "banners opened" },
    { icon: ShoppingBasketIcon, label: "Product interest", value: counts.products, text: "products opened from its page" },
    { icon: UsersIcon, label: "Sellers", value: sellers.length, text: `with ${plural(shown, "product")} showing` },
  ];
  return (
    <>
      <div className={styles.results}>
        {(state === "ended" ? figures.slice(0, 3) : figures).map(({ icon: Icon, label, value, text }) => <div key={label}><Icon aria-hidden="true" /><span>{label}</span><strong>{number(value)}</strong><small>{text}</small></div>)}
      </div>
      {state === "scheduled" && <p className={styles.none}>It hasn't started, so there is nothing to count yet.</p>}
      {state !== "ended" && <>
        <section aria-labelledby="campaign-sellers">
          <h3 id="campaign-sellers" className={styles.subhead}>Participating sellers <span>{number(sellers.length)}</span></h3>
          {sellers.length ? (
            <ul className={styles.sellers}>
              {sellers.map(({ name, products }, index) => <li key={`${name}-${index}`}><span>{name}</span><i aria-hidden="true"><i style={{ width: `${(products / sellers[0]!.products) * 100}%` }} /></i><b>{plural(products, "product")}</b></li>)}
            </ul>
          ) : <p className={styles.none}>No product qualifies now. Products need a discount of their own and stock.</p>}
        </section>
        {preview.length > 0 && (
          <section aria-labelledby="campaign-showing">
            <h3 id="campaign-showing" className={styles.subhead}>What shoppers see now <span>{number(shown)}</span></h3>
            <ul className={styles.showing}>{preview.map((product) => <li key={product._id}><Thumb src={product.image} size={52} /><b>{product.name}</b><small>{money(product.price)} · {product.discount}% off</small></li>)}</ul>
          </section>
        )}
      </>}
    </>
  );
}

export default function PublishStep({ saved, form, holding }: { saved: CampaignDetail | null; form: CampaignForm; holding: Holding }) {
  return (
    <>
      {saved?.campaign.published ? <Results saved={saved} /> : <BeforePublishing form={form} holding={holding} />}
      {saved && (
        <section aria-labelledby="campaign-history">
          <h3 id="campaign-history" className={styles.subhead}>History</h3>
          <ol className={styles.history}>
            {saved.campaign.history.map((entry, index) => <li key={`${entry.at}-${index}`}><b>{ACTIONS[entry.action]}</b> by {entry.actor}<small>{date(entry.at, true)}{entry.note && ` · ${entry.note}`}</small></li>)}
          </ol>
        </section>
      )}
    </>
  );
}
