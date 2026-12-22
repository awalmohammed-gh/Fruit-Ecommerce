/**
 * HomepageSettings: Settings → Homepage Content: the four store highlights under the hero (their icons stay, in this
 * order), the headings of the home page sections, and (2026-12-22 redesign) the product sections themselves: which
 * are shown, how many cards each row has, the Affordable Finds price range and when a card says "Only N left".
 * Module: pages/admin/settings. Props: SectionProps. The server checks every value again (validateContent.home).
 */
import { useState } from "react";
import { LeafIcon, MapPinIcon, ShoppingBagIcon, TruckIcon, SparklesIcon, HeadingIcon, LayoutListIcon } from "lucide-react";
import toast from "../../../components/toast/toast";
import Panel from "../../../components/admin/Panel";
import type { SectionHeading } from "../../../frontApisRoute/content";
import { FieldGroup, SaveBar, SwitchField, TextField } from "./fields";
import { useContentDraft, type SectionProps } from "./useContentDraft";

import { HOME_SECTIONS, homeSettings, type HomeSettings } from "../../../utils/homeSections";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

// The four highlights keep their icons (in this order) on the storefront.
const ICONS = [LeafIcon, TruckIcon, ShoppingBagIcon, MapPinIcon];

function HeadingFields({ value, onChange, checked }: { value: SectionHeading; onChange: (patch: Partial<SectionHeading>) => void; checked: boolean }) {
  return (
    <div className={ui.formGrid}>
      <TextField label="Small heading" optional value={value.eyebrow} onChange={(eyebrow) => onChange({ eyebrow })} max={60} hint="Orange capitals above the heading." />
      <TextField label="Heading" value={value.heading} onChange={(heading) => onChange({ heading })} max={80} error={checked && !value.heading.trim() ? "Add a heading" : undefined} />
      <TextField label="Description" optional value={value.description} onChange={(description) => onChange({ description })} max={200} className={ui.span2} />
    </div>
  );
}

/** A whole number from the form, or NaN. */
const whole = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value) : NaN);
const within = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

/** One number box with its label and direction; the value stays text while typing. */
function NumberField({ label, hint, value, onChange, min, max, error }: { label: string; hint: string; value: number; onChange: (value: number) => void; min: number; max: number; error?: string }) {
  const [text, setText] = useState(String(value));
  return (
    <label className={ui.field}>
      <span className={ui.label}>{label}</span>
      <input type="number" inputMode="numeric" className={ui.input} min={min} max={max} step={1} value={text}
        onChange={(event) => { setText(event.target.value); onChange(whole(event.target.value)); }} />
      <span className={ui.hint} role={error ? "alert" : undefined} style={error ? { color: "#b91c1c" } : undefined}>{error ?? hint}</span>
    </label>
  );
}

export default function HomepageSettings(props: SectionProps) {
  const { draft, setDraft, dirty, saving, save, discard } = useContentDraft("homepage", ["sections", "home"], props);
  const [checked, setChecked] = useState(false);
  // Fields re-read the saved numbers after Discard.
  const [resets, setResets] = useState(0);
  const { features, categories, popular } = draft.sections;
  const home = homeSettings(draft.home);
  const setSections = (patch: Partial<typeof draft.sections>) => setDraft((previous) => ({ ...previous, sections: { ...previous.sections, ...patch } }));
  const setHome = (patch: Partial<HomeSettings>) => setDraft((previous) => ({ ...previous, home: { ...homeSettings(previous.home), ...patch } }));
  const errors = {
    perSection: within(home.perSection, 4, 24) ? undefined : "Use a whole number from 4 to 24",
    lowStockAt: within(home.lowStockAt, 1, 100) ? undefined : "Use a whole number from 1 to 100",
    affordableMin: within(home.affordableMin, 0, 100000) ? undefined : "Use a whole number of cedis",
    affordableMax: !within(home.affordableMax, 0, 100000) ? "Use a whole number of cedis" : home.affordableMax < home.affordableMin ? "Must be at least the lowest price" : undefined,
  };

  const onSave = () => {
    setChecked(true);
    if (features.some((feature) => !feature.title.trim()) || !categories.heading.trim() || !popular.heading.trim() || Object.values(errors).some(Boolean)) return void toast.error("Some fields need attention");
    void save();
  };

  return (
    <>
      <Panel icon={SparklesIcon} id="home-highlights" title="Store highlights" description="The four short points in the white strip under the hero.">
        <div className={s.fields}>
          {features.map((feature, index) => {
            const Icon = ICONS[index]!;
            const update = (patch: Partial<typeof feature>) => setSections({ features: features.map((item, at) => (at === index ? { ...item, ...patch } : item)) });
            return (
              <div key={index} className={s.highlight}>
                <span className={s.highlightIcon} aria-hidden="true"><Icon /></span>
                <TextField label={`Highlight ${index + 1}`} value={feature.title} onChange={(title) => update({ title })} max={40} error={checked && !feature.title.trim() ? "Add a title" : undefined} />
                <TextField label="Short description" optional value={feature.description} onChange={(description) => update({ description })} max={80} />
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel icon={HeadingIcon} id="home-headings" title="Section headings" description="The headings above the product sections on the homepage.">
        <div className={s.fields}>
          <FieldGroup title="Shop by category">
            <HeadingFields value={categories} checked={checked} onChange={(patch) => setSections({ categories: { ...categories, ...patch } })} />
          </FieldGroup>
          <FieldGroup title="Popular products">
            <HeadingFields value={popular} checked={checked} onChange={(patch) => setSections({ popular: { ...popular, ...patch } })} />
          </FieldGroup>
        </div>
      </Panel>

      <Panel icon={LayoutListIcon} id="home-sections" title="Homepage sections" description="The rows of products on the home page, from top to bottom. A row with nothing to show is left out by itself.">
        <div className={s.fields} key={resets}>
          <FieldGroup title="Show on the home page">
            {HOME_SECTIONS.map(({ key, label }) => (
              <SwitchField key={key} label={label} checked={!home.hidden.includes(key)}
                hint={key === "sponsored" ? "Only products whose seller paid for a boost (Marketing → Boosts)." : undefined}
                onChange={(shown) => setHome({ hidden: shown ? home.hidden.filter((entry) => entry !== key) : [...home.hidden, key] })} />
            ))}
          </FieldGroup>
          <FieldGroup title="Rows and stock">
            <div className={ui.formGrid}>
              <NumberField label="Products in each row" hint="From 4 to 24. Six fit across a desktop screen; the rest slide in." value={home.perSection} min={4} max={24}
                error={checked ? errors.perSection : undefined} onChange={(perSection) => setHome({ perSection })} />
              <NumberField label={'Say "Only N left" at or below'} hint={'At or below this many, a product card says "Only 3 left"; above it, "18 in stock".'} value={home.lowStockAt} min={1} max={100}
                error={checked ? errors.lowStockAt : undefined} onChange={(lowStockAt) => setHome({ lowStockAt })} />
            </div>
          </FieldGroup>
          <FieldGroup title="Affordable Finds price range (GH₵)">
            <div className={ui.formGrid}>
              <NumberField label="Lowest price" hint="Products priced from this amount." value={home.affordableMin} min={0} max={100000}
                error={checked ? errors.affordableMin : undefined} onChange={(affordableMin) => setHome({ affordableMin })} />
              <NumberField label="Highest price" hint="Up to and including this amount." value={home.affordableMax} min={0} max={100000}
                error={checked ? errors.affordableMax : undefined} onChange={(affordableMax) => setHome({ affordableMax })} />
            </div>
          </FieldGroup>
        </div>
      </Panel>

      <SaveBar updatedAt={props.content.updatedAt} dirty={dirty} saving={saving} onSave={onSave} onDiscard={() => { discard(); setChecked(false); setResets((count) => count + 1); }} />
    </>
  );
}
