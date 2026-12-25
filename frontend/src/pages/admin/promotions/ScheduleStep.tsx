/**
 * ScheduleStep: step 3 of the campaign form: the banner's picture and headline, and when the campaign starts and ends.
 * Module: pages/admin/promotions. Props: form, update, problem (with the dates), days (the longest a campaign may run),
 * started (it is already running) and onBusy (a picture is being uploaded). Times are in the administrator's own zone.
 */
import { CalendarClockIcon } from "lucide-react";
import { fromLocalInput, localInput } from "../../../utils/promotions";
import { endAfter, lengthText } from "../lib/promotionPage";
import { TextField } from "../settings/fields";
import ImageField from "../settings/ImageField";
import ui from "../../../components/admin/ui.module.css";
import type { CampaignForm, UpdateForm } from "./campaignForm";
import styles from "./editor.module.css";

const LENGTHS = [{ days: 3, label: "3 days" }, { days: 7, label: "1 week" }, { days: 14, label: "2 weeks" }, { days: 30, label: "30 days" }];

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (iso: string) => void }) {
  return (
    <label className={ui.field}>
      <span className={ui.label}>{label}</span>
      <input type="datetime-local" className={ui.input} value={localInput(value)} onChange={(event) => onChange(fromLocalInput(event.target.value))} />
    </label>
  );
}

interface ScheduleStepProps { form: CampaignForm; update: UpdateForm; problem: string | undefined; days: number; started: boolean; onBusy: (busy: boolean) => void }

export default function ScheduleStep({ form, update, problem, days, started, onBusy }: ScheduleStepProps) {
  const { startsAt, endsAt } = form, length = lengthText(startsAt, endsAt);
  return (
    <>
      <ImageField label="Banner picture" optional value={form.banner} onChange={(banner) => update({ banner })} onBusy={onBusy} recommended={{ width: 1600, height: 400 }}
        note="Keep the left side calm: the name and headline go there. Without a picture the banner is plain green." uploadedHint="Save the campaign to keep it." />
      <TextField label="Headline" optional multiline value={form.headline} max={200} onChange={(headline) => update({ headline })} placeholder="Enjoy discounted fresh produce from our trusted sellers." hint="One short sentence under the name. Three lines at most show on the banner." />
      <div className={styles.dates}>
        <DateField label="Starts" value={startsAt} onChange={(next) => update({ startsAt: next })} />
        <DateField label="Ends" value={endsAt} onChange={(next) => update({ endsAt: next })} />
      </div>
      <div className={styles.lengths}>
        <span>Run for</span>
        {LENGTHS.map((entry) => <button key={entry.days} type="button" className={styles.chip} aria-pressed={!!startsAt && endsAt === endAfter(startsAt, entry.days)} disabled={!startsAt} onClick={() => update({ endsAt: endAfter(startsAt, entry.days) })}>{entry.label}</button>)}
        {!started && <button type="button" className={styles.chip} onClick={() => update({ startsAt: new Date().toISOString() })}>Start now</button>}
      </div>
      {problem ? <p className={styles.error} role="alert">{problem}</p>
        : <p className={styles.length}><CalendarClockIcon aria-hidden="true" /> {length && `Runs for ${length}. `}A campaign can run for up to {days} days, in your time zone.</p>}
    </>
  );
}
