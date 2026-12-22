/**
 * CampaignForm: the dialog that makes or changes a brand's advert by hand, for one agreed on the phone or to change one.
 * Module: pages/admin/brands. Used by CampaignsTab. A brand's own request needs no form: it is only approved.
 * It saves a draft: pictures, words and link may still be missing, and are asked for when it is sent for approval.
 * Both pictures are uploaded here (checked and rebuilt by the server); the preview shows them as the store will.
 * Once Finance has confirmed the money, the brand and the price are fixed.
 * Choosing a package fills in its places, days and price; each can still be changed.
 * Props: settings (the packages), campaign (the draft to change, or null for a new one), brands, onClose, onSaved.
 */
import { useId, useState } from "react";
import FormDialog, { NumberField, TextField } from "../../../components/admin/FormDialog";
import ui from "../../../components/admin/ui.module.css";
import { BRAND_PLACES, brandsApi, PHONE_PICTURE, WIDE_PICTURE, type Brand, type BrandPlace, type BrandSettings, type Campaign } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";
import { daysBetween, startOf } from "../../../utils/brandTimes";
import { useCategories } from "../lib/useCategories";
import ImageField from "../settings/ImageField";
import pages from "../pages.module.css";
import AdvertPreview from "./AdvertPreview";
import StartFields from "./StartFields";
import styles from "./brands.module.css";

interface CampaignFormProps { settings: BrandSettings; campaign: Campaign | null; brands: Brand[]; onClose: () => void; onSaved: () => void }

export default function CampaignForm({ settings, campaign, brands, onClose, onSaved }: CampaignFormProps) {
  const id = useId();
  const active = brands.filter((brand) => brand.status === "active");
  const [form, setForm] = useState(() => ({
    brand: campaign?.brand._id ?? (active.length === 1 ? active[0]!._id : ""), name: campaign?.name ?? "", places: campaign?.places ?? [] as BrandPlace[], category: campaign?.category ?? "",
    day: campaign?.startsAt.slice(0, 10) ?? "", time: campaign?.startsAt.slice(11, 16) ?? "08:00",
    days: campaign ? String(daysBetween(campaign.startsAt, campaign.endsAt)) : "7", wideImage: campaign?.wideImage ?? "", phoneImage: campaign?.phoneImage ?? "",
    alt: campaign?.alt ?? "", link: campaign?.link ?? "", price: campaign ? String(campaign.price) : "",
  }));
  const set = (patch: Partial<typeof form>) => setForm((previous) => ({ ...previous, ...patch }));
  const [uploads, setUploads] = useState({ wide: false, phone: false });
  const { options } = useCategories();
  const { busy, error, submit } = useSubmit("Unable to save the campaign");
  const paid = !!campaign?.payment, uploading = uploads.wide || uploads.phone;
  const brandName = brands.find((brand) => brand._id === form.brand)?.name ?? "";
  const startsAt = startOf(form.day, form.time), days = Number(form.days);
  const fillFrom = (key: string) => {
    const pack = settings.packages.find((row) => row.key === key);
    if (pack) set({ places: pack.places, days: String(pack.days), ...(!paid && { price: pack.price ? String(pack.price) : "" }) });
  };
  const ready = !!form.brand && !!form.name.trim() && form.places.length > 0 && !!startsAt && Number.isInteger(days) && days >= 1 && Number(form.price) >= 1 && !uploading;
  const toggle = (place: BrandPlace) => set({ places: form.places.includes(place) ? form.places.filter((entry) => entry !== place) : [...form.places, place] });
  return (
    <FormDialog wide title={campaign ? `Edit ${campaign.name}` : "New campaign"} submitLabel={uploading ? "Uploading…" : "Save draft"} busy={busy} error={error} disabled={!ready} onClose={onClose}
      description="Saved as a draft. Nothing runs until it is approved and paid."
      onSubmit={() => { void submit(() => brandsApi.saveCampaign(campaign?._id ?? null, { ...form, start: startsAt, days, price: Number(form.price) }), () => { onSaved(); onClose(); }); }}>
      <div className={ui.formGrid}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-brand`}>Brand</label>
          <select id={`${id}-brand`} className={ui.select} value={form.brand} disabled={busy || paid} onChange={(event) => set({ brand: event.target.value })}>
            <option value="">Choose the brand</option>
            {brands.filter((brand) => brand.status === "active" || brand._id === form.brand).map((brand) => <option key={brand._id} value={brand._id}>{brand.name}</option>)}
          </select>
        </div>
        <TextField label="Campaign name" value={form.name} onChange={(name) => set({ name })} max={80} disabled={busy} placeholder="New year cooking oil" hint="Only staff see this." />
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-package`}>Fill in from a package (optional)</label>
        <select id={`${id}-package`} className={ui.select} value="" disabled={busy} onChange={(event) => fillFrom(event.target.value)}>
          <option value="">Choose a package</option>
          {settings.packages.map((row) => <option key={row.key} value={row.key}>{row.name}, {row.days} days</option>)}
        </select>
        <span className={ui.hint}>Fills in the places, days and price below. You can still change them.</span>
      </div>
      <fieldset className={styles.places} disabled={busy}>
        <legend className={ui.label}>Where it goes (one or more)</legend>
        {BRAND_PLACES.map((place) => (
          <label key={place.value} className={pages.choice}>
            <input type="checkbox" checked={form.places.includes(place.value)} onChange={() => toggle(place.value)} />
            <span className={pages.choiceMain}><span className={ui.cellPrimary}>{place.label}</span><span className={ui.cellSecondary}>{place.hint}</span></span>
          </label>
        ))}
      </fieldset>
      {form.places.includes("category") && (
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-category`}>Which category pages</label>
          <select id={`${id}-category`} className={ui.select} value={form.category} disabled={busy} onChange={(event) => set({ category: event.target.value })}>
            <option value="">Every category</option>
            {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
      )}
      <NumberField label="Number of days" unit="days" value={form.days} onChange={(value) => set({ days: value })} disabled={busy} />
      <StartFields day={form.day} time={form.time} days={days} disabled={busy} onChange={set} />
      <NumberField label="Agreed price" unit="GHS" value={form.price} onChange={(price) => set({ price })} disabled={busy || paid}
        hint={paid ? "Already paid, so it can't change." : "For all the days, as agreed with the brand."} />
      <ImageField folder="brands" label="Wide picture (computers and tablets)" value={form.wideImage} onChange={(wideImage) => set({ wideImage })} recommended={WIDE_PICTURE} uploadedHint="Save the draft to keep it."
        note="Keep words away from the top right corner, where Advertisement is written." onBusy={(wide) => setUploads((previous) => ({ ...previous, wide }))} />
      <ImageField folder="brands" label="Phone picture" value={form.phoneImage} onChange={(phoneImage) => set({ phoneImage })} recommended={PHONE_PICTURE} uploadedHint="Save the draft to keep it."
        note="Use fewer and bigger words than on the wide one." onBusy={(phone) => setUploads((previous) => ({ ...previous, phone }))} />
      <TextField label="What the picture says" value={form.alt} onChange={(alt) => set({ alt })} max={160} disabled={busy} placeholder="Golden Oil: two litres for GH₵60" hint="Read aloud to people who can't see the picture." />
      <TextField label="Where it leads" value={form.link} onChange={(link) => set({ link })} max={500} disabled={busy} placeholder="https://" hint="The brand's own web page (https://…), or a page on this store such as /products." />
      <AdvertPreview wideImage={form.wideImage} phoneImage={form.phoneImage} alt={form.alt} brand={brandName} />
    </FormDialog>
  );
}
