/**
 * EditorSide: beside the campaign form: the banner as shoppers will see it, changing while someone types, and what is
 * ready. Module: pages/admin/promotions. A line of the list opens its step. Props: form, problems (by field), holding,
 * state (the campaign's) and onStep. No requests.
 */
import { CheckIcon, CircleAlertIcon, CircleDashedIcon } from "lucide-react";
import type { CampaignState } from "../../../frontApisRoute/promotions";
import { endsText } from "../../../utils/promotions";
import { date, plural } from "../lib/format";
import { PLACE_NAMES, type Problem, type StepNumber } from "../lib/promotionPage";
import type { CampaignForm } from "./campaignForm";
import StoreFrame from "./StoreFrame";
import type { Holding } from "./useHolding";
import page from "./promotions.module.css";
import styles from "./editor.module.css";

interface EditorSideProps { form: CampaignForm; problems: Partial<Record<Problem, string>>; holding: Holding; state: CampaignState; onStep: (step: StepNumber) => void }

export default function EditorSide({ form, problems, holding, state: campaignState, onStep }: EditorSideProps) {
  const checks: { label: string; text: string; step: StepNumber; state: "done" | "open" | "warn" }[] = [
    { label: "Name", text: problems.name ?? problems.slug ?? form.name, step: 1, state: problems.name || problems.slug ? "open" : "done" },
    { label: "Placement", text: problems.places ?? form.placements.map((place) => PLACE_NAMES[place]).join(", "), step: 1, state: problems.places ? "open" : "done" },
    // An ended campaign shows no products, so what would qualify today says nothing about it.
    ...(campaignState === "ended" ? [] : [{ label: "Products", text: problems.contents ?? (holding.loading ? "Counting…" : `${plural(holding.items.length, "product")} from ${plural(holding.sellers, "seller")}`), step: 2 as const, state: problems.contents ? "open" as const : holding.items.length || holding.loading ? "done" as const : "warn" as const }]),
    { label: "Schedule", text: problems.dates ?? `${date(form.startsAt)} – ${date(form.endsAt)}`, step: 3, state: problems.dates ? "open" : "done" },
    { label: "Banner picture", text: form.banner ? "Added" : "Optional: plain green without one", step: 3, state: form.banner ? "done" : "warn" },
  ];
  const ICONS = { done: CheckIcon, open: CircleDashedIcon, warn: CircleAlertIcon };
  return (
    <aside className={styles.side} aria-label="Preview and what is ready">
      <section className={page.card} aria-labelledby="live-preview">
        <header className={page.cardHead}><h2 id="live-preview">Live preview</h2></header>
        <StoreFrame name={form.name.trim() || "Your campaign name"} headline={form.headline.trim() || "Your headline goes here."} banner={form.banner} {...(!problems.dates && campaignState !== "ended" && { ends: endsText(form.endsAt) })} />
        <p className={page.previewNote}>This is how the banner looks in the shop.</p>
      </section>
      <section className={page.card} aria-labelledby="campaign-ready">
        <header className={page.cardHead}><h2 id="campaign-ready">{checks.some((check) => check.state === "open") ? "Still needed" : campaignState !== "draft" ? "At a glance" : "Ready to publish"}</h2></header>
        <ul className={styles.checks}>
          {checks.map(({ label, text, step, state }) => {
            const Icon = ICONS[state];
            return <li key={label}><button type="button" data-state={state} onClick={() => onStep(step)}><Icon aria-hidden="true" /><span><b>{label}</b><small>{text}</small></span></button></li>;
          })}
        </ul>
      </section>
    </aside>
  );
}
