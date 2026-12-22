/**
 * BrandForm: the dialog that adds or changes a brand. Module: pages/admin/brands. Used by BrandsTab. A brand that sends
 * a request is added by itself when it is approved.
 * Props: brand (the one to change, or null for a new one), onClose, onSaved.
 */
import { useState } from "react";
import FormDialog, { TextField } from "../../../components/admin/FormDialog";
import ui from "../../../components/admin/ui.module.css";
import { brandsApi, type Brand, type BrandInput } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";

const EMPTY: BrandInput = { name: "", contactName: "", email: "", phone: "", website: "", business: "", notes: "" };
interface BrandFormProps { brand: Brand | null; onClose: () => void; onSaved: () => void }

export default function BrandForm({ brand, onClose, onSaved }: BrandFormProps) {
  const [form, setForm] = useState<BrandInput>(() => {
    const from = { ...EMPTY, ...brand };
    return { name: from.name, contactName: from.contactName, email: from.email, phone: from.phone, website: from.website, business: from.business, notes: from.notes };
  });
  const { busy, error, submit } = useSubmit("Unable to save the brand");
  const field = (key: keyof BrandInput) => ({ value: form[key], disabled: busy, onChange: (value: string) => setForm((previous) => ({ ...previous, [key]: value })) });
  const ready = [form.name, form.contactName, form.email, form.phone].every((value) => value.trim());
  return (
    <FormDialog wide title={brand ? `Edit ${brand.name}` : "Add a brand"} submitLabel={brand ? "Save brand" : "Add brand"} busy={busy} error={error} disabled={!ready} onClose={onClose}
      description="Only staff see these details, never shoppers." onSubmit={() => { void submit(() => brandsApi.saveBrand(brand?._id ?? null, form), () => { onSaved(); onClose(); }); }}>
      <div className={ui.formGrid}>
        <TextField label="Brand name" {...field("name")} max={100} autoFocus hint="Shown on the advert beside the word Advertisement." />
        <TextField label="What they sell (optional)" {...field("business")} max={80} placeholder="Cooking oil" />
        <TextField label="Contact person" {...field("contactName")} max={80} />
        <TextField label="Phone" {...field("phone")} max={25} placeholder="024 123 4567" />
        <TextField label="Email" {...field("email")} max={254} />
        <TextField label="Website (optional)" {...field("website")} max={300} placeholder="https://" />
      </div>
      <TextField label="Notes (optional)" {...field("notes")} max={1000} lines={3} hint="For staff only: what was agreed, who to call." />
    </FormDialog>
  );
}
