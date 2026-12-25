/**
 * CampaignDialog: one campaign in full (both pictures, where, days, price, payment, history) with the steps that are
 * possible now. Module: pages/admin/brands. Used by CampaignsTab, so nobody approves an advert without seeing it.
 * Steps by status: draft (edit, send for approval, cancel); waiting (approve or send back: Super Admin only; take back);
 * approved (send the payment link again while it is not paid, move the start until it has run, pause, take back to
 * change, cancel); paused (resume, take back, cancel). The server checks each again.
 * A paid one also has the link to the brand's own results page (ResultsLinkBox.tsx).
 * The Super Admin can also delete one that isn't paid or is over (CampaignsTab.tsx asks first). A deleted one
 * (`deleted`) can only be read or brought back.
 * Props: campaign, superAdmin, deleted, onEdit, onDelete, onRestore, onClose, onChanged.
 */
import { useState } from "react";
import { CheckIcon, Trash2Icon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import FormDialog, { TextField } from "../../../components/admin/FormDialog";
import Modal from "../../../components/admin/Modal";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { brandsApi, CAMPAIGN_STATE, methodName, placeName, type Campaign, type CampaignStep, type PayLinkAnswer } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";
import { daysBetween, startOf } from "../../../utils/brandTimes";
import { useCategories } from "../lib/useCategories";
import { campaignDays, day } from "../lib/brandDays";
import { date, money } from "../lib/format";
import pages from "../pages.module.css";
import AdvertPreview from "./AdvertPreview";
import AdvertResults from "./AdvertResults";
import PayLinkBox from "./PayLinkBox";
import ResultsLinkBox from "./ResultsLinkBox";
import StartFields from "./StartFields";
import styles from "./brands.module.css";

const HISTORY: Record<string, string> = {
  created: "Created", edited: "Changed", submitted: "Sent for approval", approved: "Approved", "sent-back": "Sent back", reopened: "Taken back to draft",
  moved: "Start moved", paused: "Paused", resumed: "Resumed", cancelled: "Cancelled", "payment-confirmed": "Payment confirmed", "payment-undone": "Payment confirmation undone",
  "link-sent": "Payment link sent again", "results-sent": "Results link sent", "results-replaced": "Results link cancelled, new one made", renewed: "Renewed by the brand", deleted: "Deleted from the list", restored: "Brought back to the list",
};
const STEP_LABEL: Record<CampaignStep, string> = { submit: "Send for approval", approve: "Approve", reopen: "Take back to change", pause: "Pause", resume: "Resume" };
const STEPS: Record<Campaign["status"], CampaignStep[]> = { draft: ["submit"], submitted: ["reopen", "approve"], approved: ["reopen", "pause"], paused: ["reopen", "resume"], cancelled: [] };
interface CampaignDialogProps { campaign: Campaign; superAdmin: boolean; deleted: boolean; onDelete: () => void; onRestore: () => void; onEdit: () => void; onClose: () => void; onChanged: () => void }

export default function CampaignDialog({ campaign, superAdmin, deleted, onDelete, onRestore, onEdit, onClose, onChanged }: CampaignDialogProps) {
  const [asking, setAsking] = useState<"send-back" | "cancel" | "move" | null>(null);
  const [reason, setReason] = useState("");
  const [start, setStart] = useState({ day: "", time: campaign.startsAt.slice(11, 16) });
  const [answer, setAnswer] = useState<PayLinkAnswer | null>(null);
  const { busy, error, submit } = useSubmit("Unable to change the campaign");
  const { options } = useCategories();
  const done = () => { onChanged(); onClose(); };
  const state = CAMPAIGN_STATE[campaign.state];

  if (asking === "move") {
    const startsAt = startOf(start.day, start.time);
    return (
      <FormDialog title={`Move the start of ${campaign.name}`} submitLabel="Save new start" busy={busy} error={error} disabled={!startsAt} onClose={() => setAsking(null)}
        description="For example because the money comes late. The number of days, the picture and the price stay the same, so it needs no new approval."
        onSubmit={() => { void submit(() => brandsApi.move(campaign._id, startsAt), done); }}>
        <StartFields {...start} days={daysBetween(campaign.startsAt, campaign.endsAt)} disabled={busy} onChange={(next) => setStart((previous) => ({ ...previous, ...next }))} />
      </FormDialog>
    );
  }
  if (asking) {
    const back = asking === "send-back";
    return (
      <FormDialog danger={!back} title={back ? `Send back ${campaign.name}?` : `Cancel ${campaign.name}?`} submitLabel={back ? "Send back" : "Cancel campaign"} busy={busy} error={error} disabled={reason.trim().length < 5}
        description={back ? "It goes back to draft so it can be changed." : `It stops for good and can't be opened again.${campaign.payment ? " The payment stays on record; if money should go back to the brand, arrange that separately." : ""}`}
        onClose={() => setAsking(null)} onSubmit={() => { void submit(() => (back ? brandsApi.sendBack : brandsApi.cancel)(campaign._id, reason.trim()), done); }}>
        <TextField label="Reason" value={reason} onChange={setReason} max={300} lines={3} disabled={busy} autoFocus hint="5 to 300 characters. Staff see it in the campaign's history." />
      </FormDialog>
    );
  }

  const ended = campaign.state === "ended", payable = campaign.status === "approved" && !campaign.payment && !ended;
  const steps = STEPS[campaign.status].filter((step) => (step !== "approve" || (superAdmin && !ended)) && !(ended && (step === "pause" || step === "resume")));
  // Until it has run: paid and started means shoppers may have seen it.
  const movable = (campaign.status === "approved" || campaign.status === "paused") && (!campaign.payment || new Date(campaign.startsAt) > new Date());
  const hasRun = campaign.views > 0 || (!!campaign.payment && new Date(campaign.startsAt) <= new Date());
  const category = campaign.category ? options.find((option) => option.value === campaign.category)?.label ?? campaign.category : "every category";
  const deleteButton = superAdmin && campaign.deletion && <button type="button" className={`${ui.button} ${ui.dangerOutline}`} disabled={busy} onClick={onDelete}><Trash2Icon aria-hidden="true" /> Delete</button>;
  return (
    <Modal open wide busy={busy} onClose={onClose} title={campaign.name} description={campaign.brand.name}
      footer={deleted ? superAdmin && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={onRestore}>Bring back</button> : campaign.status === "cancelled" ? deleteButton || undefined : <>
        {deleteButton}
        <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={busy} onClick={() => setAsking("cancel")}>Cancel campaign</button>
        {campaign.status === "draft" && <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={onEdit}>Edit</button>}
        {campaign.status === "submitted" && superAdmin && <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => setAsking("send-back")}>Send back</button>}
        {movable && <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => setAsking("move")}>Move the start</button>}
        {payable && <button type="button" className={`${ui.button} ${ui.primary}`} disabled={busy} onClick={() => { void submit(() => brandsApi.payLink(campaign._id), (result) => { setAnswer(result); onChanged(); }); }}>Send payment link</button>}
        {steps.map((step) => (
          <button key={step} type="button" className={`${ui.button} ${step === "reopen" || step === "pause" ? ui.secondary : ui.primary}`} disabled={busy} onClick={() => { void submit(() => brandsApi.step(campaign._id, step), done); }}>
            {step === "approve" && <CheckIcon aria-hidden="true" />}{STEP_LABEL[step]}
          </button>
        ))}
      </>}>
      <div className={pages.stack16}>
        <div><Badge tone={state.tone}>{state.label}</Badge></div>
        {error && <Notice tone="error">{error}</Notice>}
        {campaign.status === "submitted" && !superAdmin && <Notice tone="info">Waiting for the Super Admin to approve it.</Notice>}
        {answer ? <PayLinkBox link={answer.link} emailed={answer.emailed} email={campaign.contact?.email} />
          : campaign.state === "awaiting-payment" ? <Notice tone="info">Approved. The brand has its private payment link{campaign.payBy && ` and can pay until ${date(campaign.payBy, true)}`}. Paid online, it runs by itself; Finance confirms other payments. If the money comes after the start, it starts then and keeps all its days.</Notice>
          : campaign.state === "unpaid" && <Notice tone="warning">Not paid in time, so another brand can take its place. Send the payment link again to give it 3 more days.</Notice>}
        <AdvertPreview wideImage={campaign.wideImage} phoneImage={campaign.phoneImage} alt={campaign.alt} brand={campaign.brand.name} />
        {hasRun && <AdvertResults campaignId={campaign._id} />}
        {campaign.payment && !deleted && <ResultsLinkBox campaign={campaign} onChanged={onChanged} />}
        <dl className={pages.factList}>
          <div><dt>Where</dt><dd>{campaign.places.map((place) => place === "category" ? `${placeName(place)} (${category})` : placeName(place)).join(", ")}</dd></div>
          {campaign.packageName && <div><dt>Package</dt><dd>{campaign.packageName}</dd></div>}
          <div><dt>Runs</dt><dd>{campaignDays(campaign)}</dd></div>
          <div><dt>Agreed price</dt><dd>{money(campaign.price)}</dd></div>
          <div><dt>Payment</dt><dd>{campaign.payment ? `${methodName(campaign.payment.method)} ${campaign.payment.reference}, ${day(campaign.payment.receivedOn)}` : "Not confirmed"}</dd></div>
          <div><dt>Leads to</dt><dd className={styles.link}>{/^https:/.test(campaign.link) ? <a href={campaign.link} target="_blank" rel="noopener noreferrer nofollow">{campaign.link}</a> : campaign.link || "Not set"}</dd></div>
          <div><dt>Picture says</dt><dd>{campaign.alt || "Not set"}</dd></div>
        </dl>
        <div className={ui.field}>
          <span className={ui.label}>History</span>
          <ol className={styles.history}>
            {[...campaign.history].reverse().map((event, index) => (
              <li key={`${event.at}-${index}`}><span className={ui.cellPrimary}>{HISTORY[event.action] ?? event.action}</span><span className={ui.cellSecondary}>{date(event.at, true)} · {event.actor}</span>{event.note && <span>{event.note}</span>}</li>
            ))}
          </ol>
        </div>
      </div>
    </Modal>
  );
}
