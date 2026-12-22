/**
 * StartFields: the date and time an advert starts, in Ghana time, with the exact end worked out from the number of days.
 * Module: pages/admin/brands. Used by the campaign form and by "Move the start" (CampaignDialog.tsx).
 * Props: day and time (as the boxes write them), days, onChange (only the part that changed), disabled.
 */
import { useId } from "react";
import ui from "../../../components/admin/ui.module.css";
import { endOf, moment } from "../../../utils/brandTimes";

interface StartFieldsProps { day: string; time: string; days: number; onChange: (next: { day?: string; time?: string }) => void; disabled?: boolean }

export default function StartFields({ day, time, days, onChange, disabled }: StartFieldsProps) {
  const id = useId(), end = day && time ? endOf(`${day}T${time}`, days) : null;
  return (
    <>
      <div className={ui.formGrid}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-day`}>Starts on</label>
          <input id={`${id}-day`} type="date" className={ui.input} value={day} disabled={disabled} onChange={(event) => onChange({ day: event.target.value })} />
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor={`${id}-time`}>At (Ghana time)</label>
          <input id={`${id}-time`} type="time" className={ui.input} value={time} disabled={disabled} onChange={(event) => onChange({ time: event.target.value.slice(0, 5) })} />
        </div>
      </div>
      <span className={ui.hint} aria-live="polite">{end ? <>It ends by itself on <strong>{moment(end)}</strong>.</> : "Choose the start and the days to see when it ends."}</span>
    </>
  );
}
