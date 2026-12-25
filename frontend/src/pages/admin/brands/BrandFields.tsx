/**
 * BrandFields: the boxes for a company's details, shared by the Brands tab (BrandForm.tsx) and New campaign
 * (CampaignForm.tsx). Module: pages/admin/brands. The server checks everything again.
 * Props: value, onChange (only the box that changed), disabled, autoFocus.
 */
import { TextField } from "../../../components/admin/FormDialog";
import ui from "../../../components/admin/ui.module.css";
import type { BrandInput } from "../../../frontApisRoute/brands";

interface BrandFieldsProps { value: BrandInput; onChange: (patch: Partial<BrandInput>) => void; disabled: boolean; autoFocus?: boolean }

export default function BrandFields({ value, onChange, disabled, autoFocus = false }: BrandFieldsProps) {
  const field = (key: keyof BrandInput) => ({ value: value[key], disabled, onChange: (next: string) => onChange({ [key]: next }) });
  return (
    <>
      <div className={ui.formGrid}>
        <TextField label="Brand name" {...field("name")} max={100} autoFocus={autoFocus} hint="Shown on the advert beside the word Advertisement." />
        <TextField label="What they sell (optional)" {...field("business")} max={80} placeholder="Cooking oil" />
        <TextField label="Contact person" {...field("contactName")} max={80} />
        <TextField label="Phone" {...field("phone")} max={25} placeholder="024 123 4567" />
        <TextField label="Email" {...field("email")} max={254} hint="Gets the payment link and the results." />
        <TextField label="Website (optional)" {...field("website")} max={300} placeholder="https://" />
      </div>
      <TextField label="Notes (optional)" {...field("notes")} max={1000} lines={3} hint="For staff only: what was agreed, who to call." />
    </>
  );
}
