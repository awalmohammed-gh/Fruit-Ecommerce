/**
 * BrandForm: the dialog that adds or changes a brand. Module: pages/admin/brands. Used by BrandsTab. A brand that sends
 * a request is added by itself when it is approved.
 * Props: brand (the one to change, or null for a new one), onClose, onSaved.
 */
import { useState } from "react";
import FormDialog from "../../../components/admin/FormDialog";
import { brandsApi, type Brand, type BrandInput } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";
import { missingDetails, NEW_BRAND } from "../lib/brandDetails";
import BrandFields from "./BrandFields";

interface BrandFormProps { brand: Brand | null; onClose: () => void; onSaved: () => void }

export default function BrandForm({ brand, onClose, onSaved }: BrandFormProps) {
  const [form, setForm] = useState<BrandInput>(() => {
    const from = { ...NEW_BRAND, ...brand };
    return { name: from.name, contactName: from.contactName, email: from.email, phone: from.phone, website: from.website, business: from.business, notes: from.notes };
  });
  const { busy, error, submit } = useSubmit("Unable to save the brand");
  return (
    <FormDialog wide title={brand ? `Edit ${brand.name}` : "Add a brand"} submitLabel={brand ? "Save brand" : "Add brand"} busy={busy} error={error} disabled={missingDetails(form).length > 0} onClose={onClose}
      description="Only staff see these details, never shoppers." onSubmit={() => { void submit(() => brandsApi.saveBrand(brand?._id ?? null, form), () => { onSaved(); onClose(); }); }}>
      <BrandFields value={form} disabled={busy} autoFocus onChange={(patch) => setForm((previous) => ({ ...previous, ...patch }))} />
    </FormDialog>
  );
}
