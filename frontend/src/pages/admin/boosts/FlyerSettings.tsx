/**
 * FlyerSettings: "Seller Dashboard Promotion", where the Super Admin controls the flyer on sellers' Home pages.
 * Module: pages/admin (Marketing). Parent: AdminBoosts.tsx, for the Super Admin only.
 * - The switch saves at once and changes nothing else: it always sends the words and picture that are already saved.
 * - The words, the picture and the buttons are a draft, seen only in the preview, until "Save and publish".
 * - A picture is uploaded when it is chosen (to its own folder, checked and rebuilt by the server), but sellers only get
 *   it after saving.
 * Props: flyer (as saved), sellable (a boost of that kind can be bought now), onSaved, onStale (load it again).
 * State: the draft, busy, uploading, the error. API: boostsApi.saveFlyer, uploadsApi.image. The server checks the Super
 * Admin and every value again, and refuses when it was changed somewhere else meanwhile.
 */
import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { Notice } from "../../../components/admin/States";
import toast, { errorMessage } from "../../../components/toast/toast";
import ui from "../../../components/admin/ui.module.css";
import { boostsApi, type BoostKind, type FlyerContent, type FlyerSettings as Saved } from "../../../frontApisRoute/boosts";
import { uploadsApi } from "../../../frontApisRoute/customers";
import { contentOf, DEFAULT_PICTURE, FLYER_LIMITS, flyerProblem, isWide, MIN_PICTURE, previewOf, sameContent } from "../../../utils/boostFlyer";
import { pictureSize } from "../../../utils/pictureSize";
import { relativeDate } from "../lib/format";
import ImageField from "../settings/ImageField";
import FlyerPreview from "./FlyerPreview";
import SectionCard from "./SectionCard";
import styles from "./boosts.module.css";

/** A picture that fills the flyer stays sharp from this width; one beside the words covers only half of it. */
const SHARP_FROM = 1200;
const BUTTONS: { kind: BoostKind; name: string; opens: string }[] = [
  { kind: "product", name: "First button", opens: "Opens the seller's Boosts page at Boost Products" },
  { kind: "store", name: "Second button", opens: "Opens the seller's Boosts page at Boost Store" },
];

interface FlyerSettingsProps { flyer: Saved; sellable: Record<BoostKind, boolean>; onSaved: (flyer: Saved) => void; onStale: () => void }

export default function FlyerSettings({ flyer, sellable, onSaved, onStale }: FlyerSettingsProps) {
  const [draft, setDraft] = useState<FlyerContent>(() => contentOf(flyer));
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const changed = !sameContent(draft, flyer);
  const change = (part: Partial<FlyerContent>) => { setDraft((current) => ({ ...current, ...part })); setError(""); };

  /** Returns what the server saved, or null when it didn't. */
  const send = async (content: FlyerContent, enabled: boolean, done: string) => {
    setBusy(true);
    setError("");
    try {
      const { headline, description, image, product, store } = contentOf(content);
      const { flyer: saved } = await boostsApi.saveFlyer({ headline, description, image, product, store, enabled, seenUpdatedAt: flyer.updatedAt ?? null });
      toast.success(done);
      onSaved(saved);
      return saved;
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save the flyer"));
      onStale();
      return null;
    } finally {
      setBusy(false);
    }
  };
  const publish = async () => {
    const problem = flyerProblem(draft);
    if (problem) { setError(problem); return; }
    const saved = await send(draft, flyer.enabled, flyer.enabled ? "Flyer published" : "Flyer saved. Switch it on to show it.");
    if (saved) setDraft(contentOf(saved));
  };
  /** Its shape decides whether it fills the flyer or stands beside the words. The server measures the stored picture itself. */
  const upload = async (file: File, onProgress: (percent: number) => void) => {
    const size = await pictureSize(file);
    if (size && (size.width < MIN_PICTURE.width || size.height < MIN_PICTURE.height)) throw new Error(`This picture is too small to look sharp. Use one of at least ${MIN_PICTURE.width} × ${MIN_PICTURE.height} pixels.`);
    if (size && isWide(size.width, size.height) && size.width < SHARP_FROM) toast.warning("This picture may look soft on a computer", { description: `It is ${size.width} px wide. ${SHARP_FROM} px or more stays sharp.` });
    const { url } = await uploadsApi.image(file, "flyer", onProgress);
    change({ wide: !size || isWide(size.width, size.height) });
    return { url };
  };
  const nothingToSell = BUTTONS.every(({ kind }) => !flyer[kind].enabled || !sellable[kind]);

  return (
    <SectionCard title="Seller Dashboard Promotion" description="Manage the promotional flyer displayed on sellers' dashboards to encourage product and store boosting." icon={ImageIcon}>
      <label className={`${styles.setting} ${styles.flyerSwitch}`}>
        <span className={styles.settingText}><b>Show promotional flyer on Seller Dashboard</b><span>Off: it leaves every seller's dashboard. Boosts already bought keep running.</span></span>
        <input type="checkbox" role="switch" className={ui.switch} checked={flyer.enabled} disabled={busy}
          onChange={(event) => { const enabled = event.target.checked; void send(flyer, enabled, enabled ? "The flyer is on" : "The flyer is off"); }} />
      </label>
      {flyer.enabled && nothingToSell && <Notice tone="warning">Sellers see the flyer, but they can't finish boosting yet. To let them, switch boosts on and add at least one plan with a price below.</Notice>}
      <FlyerPreview flyer={previewOf(draft)} off={!flyer.enabled} />

      <form className={styles.flyerForm} onSubmit={(event) => { event.preventDefault(); void publish(); }} noValidate>
        <div className={styles.flyerFields}>
          <label className={ui.field}>
            <span className={ui.label}>Flyer headline</span>
            <input className={ui.input} value={draft.headline} maxLength={FLYER_LIMITS.headline} disabled={busy} onChange={(event) => change({ headline: event.target.value })} />
            <span className={ui.hint}>{draft.headline.length} of {FLYER_LIMITS.headline} characters</span>
          </label>
          <label className={ui.field}>
            <span className={ui.label}>Flyer description</span>
            <textarea className={ui.textarea} rows={3} value={draft.description} maxLength={FLYER_LIMITS.description} disabled={busy} onChange={(event) => change({ description: event.target.value })} />
            <span className={ui.hint}>{draft.description.length} of {FLYER_LIMITS.description} characters</span>
          </label>
        </div>
        <ImageField label="Flyer picture" value={draft.image} onChange={(image) => change({ image })} recommended={{ width: 2000, height: 667 }} folder="flyer" upload={upload} onBusy={setUploading} uploadOnly
          uploadedHint="Check the preview, then save to publish it." fit="contain" note="Any other shape works too: it stands beside the words. Leave words out of the picture; they are added on top."
          extra={draft.image !== DEFAULT_PICTURE && <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy || uploading} onClick={() => change({ image: DEFAULT_PICTURE, wide: true })}>Use the default picture</button>} />
        {BUTTONS.map(({ kind, name, opens }) => (
          <div key={kind} className={styles.flyerButton} data-off={!draft[kind].enabled || undefined}>
            <label className={ui.field}>
              <span className={ui.label}>{name}</span>
              <input className={ui.input} value={draft[kind].label} maxLength={FLYER_LIMITS.label} disabled={busy || !draft[kind].enabled} onChange={(event) => change({ [kind]: { ...draft[kind], label: event.target.value } })} />
              <span className={ui.hint}>{opens}</span>
            </label>
            <input type="checkbox" role="switch" className={ui.switch} aria-label={`Show the ${name.toLowerCase()}`} checked={draft[kind].enabled} disabled={busy} onChange={(event) => change({ [kind]: { ...draft[kind], enabled: event.target.checked } })} />
          </div>
        ))}
        {error && <Notice tone="error">{error}</Notice>}
        <div className={styles.flyerSave}>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={busy || uploading || !changed}>{busy ? "Saving…" : "Save and publish"}</button>
          {changed && <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy || uploading} onClick={() => { setDraft(contentOf(flyer)); setError(""); }}>Undo changes</button>}
          <p>{changed ? "Not saved yet. Sellers still have the old one. Those who closed it will see the new one." : flyer.updatedAt ? `Last changed ${relativeDate(flyer.updatedAt)} by ${flyer.updatedBy}` : "GreenFarm's starting flyer"}</p>
        </div>
      </form>
    </SectionCard>
  );
}
