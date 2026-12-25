/**
 * CampaignEditor: a new or saved campaign in four steps: details, products, banner and schedule, publish and track. Module:
 * pages/admin/promotions; opened by CampaignScreen.tsx, which starts it afresh for every saved version.
 * State: the form, the picture upload, what is being saved, whether saving was tried (problems show from then on), whether
 * someone else changed the campaign (stale) and the open question. The step is in the address.
 * API: promotionsAdminApi create, save, publish. Publishing saves first when something changed, so it is one press.
 * The server checks everything again, and refuses a version someone else changed since (409).
 */
import { useEffect, useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, ExternalLinkIcon, LinkIcon, LoaderCircleIcon, RocketIcon, SaveIcon, SquareIcon, Trash2Icon } from "lucide-react";
import ActionMenu, { type MenuAction } from "../../../components/admin/ActionMenu";
import Badge from "../../../components/admin/Badge";
import { ConfirmDialog } from "../../../components/admin/Modal";
import { Notice } from "../../../components/admin/States";
import toast, { errorMessage } from "../../../components/toast/toast";
import { ApiError } from "../../../frontApisRoute/client";
import { promotionsAdminApi, type CampaignDetail } from "../../../frontApisRoute/promotions";
import { promotionPath } from "../../../utils/links";
import { formProblems } from "../../../utils/promotions";
import { date, plural } from "../lib/format";
import { firstProblemStep, runText, STATE_NAMES, STEPS, type StepNumber } from "../lib/promotionPage";
import ui from "../../../components/admin/ui.module.css";
import { DEFAULT_LIMITS, formOf, inputOf, sameForm, type CampaignForm } from "./campaignForm";
import { copyLink, STATE_TONES } from "./campaignState";
import DetailsStep from "./DetailsStep";
import EditorSide from "./EditorSide";
import ProductsStep from "./ProductsStep";
import PublishStep from "./PublishStep";
import RemoveDialog from "./RemoveDialog";
import ScheduleStep from "./ScheduleStep";
import Stepper from "./Stepper";
import { useHolding } from "./useHolding";
import styles from "./editor.module.css";

const INTRO: Record<StepNumber, string> = {
  1: "What the campaign is called, and where shoppers find it.",
  2: "Only products that sellers already reduced can join. Prices never change.",
  3: "What the banner looks like, and when shoppers see it.",
  4: "Check it once more, then go live. The results will show here.",
};

interface CampaignEditorProps {
  saved: CampaignDetail | null; step: StepNumber; onStep: (step: StepNumber) => void; onClose: () => void;
  /** A saved version came back: from a new campaign too, which then has its own address. */
  onSaved: (detail: CampaignDetail, step: StepNumber) => void;
  onReload: () => void;
}

export default function CampaignEditor({ saved, step, onStep, onClose, onSaved, onReload }: CampaignEditorProps) {
  const [start] = useState(() => formOf(saved));
  const [form, setForm] = useState<CampaignForm>(start);
  const [busy, setBusy] = useState<"save" | "publish" | null>(null);
  const [uploading, setUploading] = useState(false);
  const [tried, setTried] = useState(false);
  const [stale, setStale] = useState(false);
  const [asking, setAsking] = useState<"publish" | "remove" | "leave" | null>(null);

  const campaign = saved?.campaign ?? null, state = campaign?.state ?? "draft", published = state !== "draft", ended = state === "ended";
  const limits = saved?.limits ?? DEFAULT_LIMITS;
  const holding = useHolding(form, limits.shown);
  const update = (patch: Partial<CampaignForm>) => setForm((current) => ({ ...current, ...patch }));
  const changed = !sameForm(form, start);
  const problems = ended ? {} : formProblems({ ...form, products: form.picks.map((pick) => pick._id) }, limits);
  const shown = tried || published ? problems : {};
  const waiting = busy !== null || uploading;

  // Closing the tab with unsaved work asks first.
  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const failed = (failure: unknown, fallback: string) => {
    if (failure instanceof ApiError && failure.status === 409 && /Another admin/.test(failure.message)) setStale(true);
    toast.error(errorMessage(failure, fallback));
  };
  /** Shows what is missing. A draft may wait for its products; publishing can't. */
  const complete = (forPublishing: boolean) => {
    setTried(true);
    const missing = firstProblemStep(forPublishing || form.mode === "category" || published ? problems : { ...problems, contents: undefined });
    if (missing === null) return true;
    onStep(missing);
    toast.error("Something is still missing", { description: "The step that needs you is open." });
    return false;
  };
  const store = () => (campaign ? promotionsAdminApi.save(campaign._id, inputOf(form), campaign.updatedAt) : promotionsAdminApi.create(inputOf(form)));

  const save = async () => {
    if (!complete(false)) return;
    setBusy("save");
    try {
      const result = await store();
      toast.success(result.message, campaign ? undefined : { description: "It stays private until you publish it." });
      onSaved(result, step);
    } catch (failure) {
      failed(failure, "We couldn't save the campaign");
      setBusy(null);
    }
  };
  const publish = async () => {
    setBusy("publish");
    let latest = saved;
    try {
      if (!latest || changed) latest = await store();
      const result = await promotionsAdminApi.publish(latest.campaign._id, latest.campaign.updatedAt);
      toast.success(result.message, { description: result.campaign.state === "scheduled" ? `Shoppers see it from ${date(result.campaign.startsAt, true)}.` : "Shoppers can see it now." });
      onSaved(result, 4);
    } catch (failure) {
      setAsking(null);
      failed(failure, "We couldn't publish the campaign");
      setBusy(null);
      // Saved but not published: carry on from the saved version, so nothing is lost or saved twice.
      if (latest && latest !== saved) onSaved(latest, 4);
    }
  };

  const status = {
    draft: campaign ? "Private: shoppers and sellers see nothing until you publish." : "Nothing is saved yet.",
    scheduled: campaign && `${runText(campaign)}: ${date(campaign.startsAt, true)}.`,
    running: campaign && `In the store until ${date(campaign.endsAt, true)}. ${runText(campaign)}.`,
    ended: campaign && `Ended ${date(campaign.endsAt, true)}. It stays on record and can't change.`,
  }[state];
  const actions: MenuAction[] = campaign && !ended ? [
    ...(published ? [{ label: "Copy the link", icon: LinkIcon, onSelect: () => void copyLink(campaign.slug) }] : []),
    { label: state === "draft" ? "Delete draft" : state === "scheduled" ? "Cancel campaign" : "End now", icon: state === "draft" ? Trash2Icon : SquareIcon, danger: true, separated: published, onSelect: () => setAsking("remove") },
  ] : [];
  const current = STEPS[step - 1]!, results = published && step === 4;

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => (changed ? setAsking("leave") : onClose())}><ArrowLeftIcon aria-hidden="true" /> All campaigns</button>
        <div className={styles.title}>
          <h1>{campaign?.name ?? "New campaign"}</h1>
          <Badge tone={STATE_TONES[state]}>{STATE_NAMES[state]}</Badge>
          <p>{status}</p>
        </div>
        <div className={styles.headerActions}>
          {state === "running" && <a href={promotionPath(campaign!.slug)} target="_blank" rel="noreferrer" className={`${ui.button} ${ui.secondary}`}><ExternalLinkIcon aria-hidden="true" /> View in the store</a>}
          {actions.length > 0 && <ActionMenu label="More actions" actions={actions} className={`${ui.button} ${ui.secondary}`}>More</ActionMenu>}
        </div>
      </header>

      <Stepper step={step} problems={problems} tried={tried || published} published={published} onStep={onStep} />
      {stale && <Notice tone="error">Someone else changed this campaign while you were editing. <button type="button" className={styles.link} onClick={onReload}>Load their version</button>; what you changed here is then lost.</Notice>}

      <div className={styles.columns}>
        <div className={styles.main}>
          <section className={styles.step} aria-labelledby="campaign-step">
            <header><h2 id="campaign-step">{results ? "Results" : current.title}</h2><p>{results ? (ended ? "How shoppers responded while it ran." : "How shoppers respond, and what the campaign holds now.") : INTRO[step]}</p></header>
            <fieldset disabled={ended} className={styles.fields}>
              {step === 1 && <DetailsStep form={form} update={update} problems={shown} published={published} />}
              {step === 2 && <ProductsStep form={form} update={update} problem={shown.contents} limits={limits} holding={holding} />}
              {step === 3 && <ScheduleStep form={form} update={update} problem={shown.dates} days={limits.days} started={state === "running"} onBusy={setUploading} />}
              {step === 4 && <PublishStep saved={saved} form={form} holding={holding} />}
            </fieldset>
          </section>
          <footer className={styles.bar}>
            <p role="status">{changed ? "Unsaved changes" : campaign ? `Saved ${date(campaign.updatedAt, true)} by ${campaign.updatedBy}` : "Saving keeps it as a private draft"}</p>
            {step > 1 && <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => onStep((step - 1) as StepNumber)}><ArrowLeftIcon aria-hidden="true" /> Back</button>}
            {!ended && <button type="button" className={`${ui.button} ${published && changed ? ui.primary : ui.secondary}`} disabled={waiting || stale || !changed} onClick={save}>
              {busy === "save" ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />} {published ? "Save changes" : "Save draft"}
            </button>}
            {step < 4 && <button type="button" className={`${ui.button} ${published ? ui.secondary : ui.primary}`} onClick={() => onStep((step + 1) as StepNumber)}>Next <ArrowRightIcon aria-hidden="true" /></button>}
            {step === 4 && !published && <button type="button" className={`${ui.button} ${ui.primary}`} disabled={waiting || stale} onClick={() => { if (complete(true)) setAsking("publish"); }}><RocketIcon aria-hidden="true" /> Publish campaign</button>}
          </footer>
        </div>
        <EditorSide form={form} problems={problems} holding={holding} state={state} onStep={onStep} />
      </div>

      <ConfirmDialog open={asking === "publish"} tone="primary" busy={busy === "publish"} title="Publish this campaign?" confirmLabel="Publish campaign" onClose={() => setAsking(null)} onConfirm={publish}
        message={<><strong>{form.name}</strong><br />Shoppers see it from {date(form.startsAt, true)} to {date(form.endsAt, true)}, with {plural(holding.items.length, "product")} now. The independent sellers in it get a notice. Prices don't change.</>} />
      <ConfirmDialog open={asking === "leave"} title="Leave without saving?" confirmLabel="Leave" onClose={() => setAsking(null)} onConfirm={onClose} message="What you changed since the last save will be lost." />
      <RemoveDialog campaign={asking === "remove" ? campaign : null} onClose={() => setAsking(null)} onFailed={failed} onDone={(result) => (result ? onSaved(result, 4) : onClose())} />
    </div>
  );
}
