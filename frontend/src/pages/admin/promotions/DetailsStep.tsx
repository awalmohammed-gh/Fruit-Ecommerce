/**
 * DetailsStep: step 1 of the campaign form: name, web address, the note for staff, and where the banner shows. Module:
 * pages/admin/promotions. Props: form, update, problems (to show), published (its address is fixed). No requests.
 */
import { HouseIcon, LockIcon, TagIcon } from "lucide-react";
import type { CampaignPlace } from "../../../frontApisRoute/promotions";
import { promotionPath } from "../../../utils/links";
import { campaignSlug } from "../../../utils/promotions";
import type { Problem } from "../lib/promotionPage";
import { TextField } from "../settings/fields";
import ui from "../../../components/admin/ui.module.css";
import type { CampaignForm, UpdateForm } from "./campaignForm";
import styles from "./editor.module.css";

const PLACES: { place: CampaignPlace; title: string; text: string; icon: typeof HouseIcon }[] = [
  { place: "home", title: "Home page", text: "In the middle of the page, after Affordable Finds.", icon: HouseIcon },
  { place: "deals", title: "Deals page", text: "At the top, above Featured Savings.", icon: TagIcon },
];

interface DetailsStepProps { form: CampaignForm; update: UpdateForm; problems: Partial<Record<Problem, string>>; published: boolean }

export default function DetailsStep({ form, update, problems, published }: DetailsStepProps) {
  const address = form.slug.trim() || campaignSlug(form.name);
  return (
    <>
      <TextField label="Campaign name" value={form.name} max={80} onChange={(name) => update({ name })} error={problems.name} placeholder="Farm Fresh Deals" hint="Shoppers read this on the banner and on the campaign's page." />
      {published ? (
        <div className={ui.field}>
          <span className={ui.label}>Web address</span>
          <span className={styles.fixed}><LockIcon aria-hidden="true" /> {promotionPath(form.slug)}</span>
          <span className={ui.hint}>A published campaign keeps its address, because shoppers may already have the link.</span>
        </div>
      ) : (
        <TextField label="Web address" optional value={form.slug} max={60} onChange={(slug) => update({ slug: slug.toLowerCase() })} error={problems.slug}
          placeholder={campaignSlug(form.name) || "farm-fresh-deals"} hint={`The campaign's page will be ${address ? promotionPath(address) : "/promotions/…"}. Left empty, it comes from the name.`} />
      )}
      <fieldset className={styles.places}>
        <legend className={ui.label}>Where the banner shows</legend>
        <div>
          {PLACES.map(({ place, title, text, icon: Icon }) => {
            const on = form.placements.includes(place);
            return (
              <label key={place} data-on={on || undefined}>
                <Icon aria-hidden="true" />
                <span><b>{title}</b><small>{text}</small></span>
                <input type="checkbox" checked={on} onChange={() => update({ placements: on ? form.placements.filter((entry) => entry !== place) : [...form.placements, place] })} />
              </label>
            );
          })}
        </div>
        {problems.places ? <p className={styles.error} role="alert">{problems.places}</p> : <p className={ui.hint}>The campaign's own page always works for anyone with the link.</p>}
      </fieldset>
      <TextField label="Internal note" optional multiline value={form.note} max={300} onChange={(note) => update({ note })} placeholder="Why we run it, who agreed to it…" hint="Only GreenFarm staff read this. Shoppers and sellers never see it." />
    </>
  );
}
