/**
 * Shared seller form controls (SellerField, sellerCard, sellerButton) and the business profile form used on the
 * seller workspace's Business profile page. The first-listing form that lived here was replaced in Phase 9 by the
 * full listing page (SellerProductForm.tsx), which adds editing, photos, discounts and publication.
 * API: PATCH /api/vendors/:slug/profile (the server checks settings:write and validates each field).
 */
import { useState, type ComponentProps, type FormEvent } from "react";
import { errorMessage } from "../../components/toast/toast";
import { sellerApi, type Seller } from "../../frontApisRoute/vendors";

export const sellerCard =
  "rounded-2xl border border-app-green/15 bg-white p-5 sm:p-6";
export const sellerButton =
  "inline-flex items-center justify-center rounded-lg bg-app-green px-4 py-2.5 font-semibold text-white hover:opacity-90 disabled:opacity-60";
const inputStyle =
  "w-full rounded-lg border border-app-green/30 bg-white p-2.5 focus-visible:outline-2 focus-visible:outline-app-green";

/** A labeled input that accepts normal React input props. */
export function SellerField({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="block space-y-1">
      <span>{label}</span>
      <input {...props} className={inputStyle} />
    </label>
  );
}

/** Handles one submission and keeps errors near the form without clearing unsaved inputs. */
function useSellerForm(
  save: (values: FormData) => Promise<void>,
  resetOnSave = false,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const target = event.currentTarget;
    const values = new FormData(target);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await save(values);
      if (resetOnSave) target.reset();
      setSaved(true);
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save your changes"));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, saved, submit };
}

const value = (values: FormData, name: string) =>
  String(values.get(name) ?? "").trim();

export function SellerProfileForm({
  seller,
  onSaved,
}: {
  seller: Seller;
  onSaved: () => void;
}) {
  const form = useSellerForm(async (values) => {
    await sellerApi.saveProfile(seller.slug, {
      businessName: value(values, "businessName"),
      description: value(values, "description"),
      location: value(values, "location"),
      businessCategory: value(values, "businessCategory"),
      logo: value(values, "logo"),
      coverImage: value(values, "coverImage"),
    });
    onSaved();
  });
  return (
    <form className={`${sellerCard} space-y-4`} onSubmit={form.submit}>
      <h2 className="text-xl font-semibold">Public business profile</h2>
      <SellerField
        name="businessName"
        label="Approved business name"
        readOnly
        value={seller.name}
      />
      <label className="block space-y-1">
        <span>Business description</span>
        <textarea
          className={inputStyle}
          name="description"
          rows={3}
          required
          maxLength={1000}
          defaultValue={seller.description}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <SellerField
          name="location"
          label="City or region"
          required
          maxLength={120}
          defaultValue={seller.location}
        />
        <SellerField
          name="businessCategory"
          label="Business category"
          required
          maxLength={80}
          defaultValue={seller.businessCategory}
        />
        <SellerField
          name="logo"
          label="Logo URL (optional)"
          type="url"
          maxLength={2048}
          defaultValue={seller.logo}
        />
        <SellerField
          name="coverImage"
          label="Cover image URL (optional)"
          type="url"
          maxLength={2048}
          defaultValue={seller.coverImage}
        />
      </div>
      {form.error && (
        <p role="alert" className="text-red-700">
          {form.error}
        </p>
      )}
      {form.saved && <p role="status">Business profile saved.</p>}
      <button className={sellerButton} disabled={form.busy}>
        {form.busy ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}
