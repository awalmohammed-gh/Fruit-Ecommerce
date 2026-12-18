/** Shared seller form controls plus the business profile and first-listing forms used in the dashboard. */
import { useState, type ComponentProps, type FormEvent } from "react";
import { errorMessage } from "../../components/toast/toast";
import { sellerApi, type Seller } from "../../frontApisRoute/vendors";
import { useStoreCategories } from "../../hooks/useStoreCategories";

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

export function SellerListingForm({
  slug,
  onSaved,
}: {
  slug: string;
  onSaved: () => void;
}) {
  const { categories, loading, error, reload } = useStoreCategories();
  const form = useSellerForm(async (values) => {
    await sellerApi.createProduct(slug, {
      name: value(values, "name"),
      description: value(values, "description"),
      category: value(values, "category"),
      unit: value(values, "unit"),
      image: value(values, "image"),
      price: Number(values.get("price")),
      stock: Number(values.get("stock")),
      publicationStatus:
        values.get("publication") === "draft" ? "draft" : "published",
    });
    onSaved();
  }, true);
  if (loading) return <p role="status">Loading product categories…</p>;
  if (error)
    return (
      <div className={sellerCard}>
        <p role="alert">{error}</p>
        <button type="button" onClick={reload} className="underline">
          Try again
        </button>
      </div>
    );
  if (!categories.length)
    return (
      <p className={sellerCard}>
        Products can be added when GreenFarm has an active product category.
      </p>
    );
  return (
    <form className={`${sellerCard} space-y-4`} onSubmit={form.submit}>
      <h2 className="text-xl font-semibold">Add a product</h2>
      <SellerField name="name" label="Product name" required maxLength={120} />
      <label className="block space-y-1">
        <span>Description</span>
        <textarea
          className={inputStyle}
          name="description"
          required
          maxLength={1000}
          rows={3}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1">
          <span>Category</span>
          <select
            className={inputStyle}
            name="category"
            required
            defaultValue=""
          >
            <option value="" disabled>
              Choose a category
            </option>
            {categories.map((category) => (
              <option key={category.slug} value={category.slug}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <SellerField
          name="unit"
          label="Unit (for example, kg)"
          required
          maxLength={30}
        />
        <SellerField
          name="price"
          label="Price (GH₵)"
          required
          type="number"
          min={0}
          step="0.01"
        />
        <SellerField
          name="stock"
          label="Units in stock"
          required
          type="number"
          min={0}
          step={1}
        />
      </div>
      <SellerField
        name="image"
        label="Product image URL"
        required
        type="url"
        maxLength={2048}
      />
      <label className="block space-y-1">
        <span>Publication</span>
        <select className={inputStyle} name="publication">
          <option value="published">Submit for moderation</option>
          <option value="draft">Keep as draft</option>
        </select>
      </label>
      {form.error && (
        <p role="alert" className="text-red-700">
          {form.error}
        </p>
      )}
      {form.saved && <p role="status">Listing saved.</p>}
      <button className={sellerButton} disabled={form.busy}>
        {form.busy ? "Saving…" : "Save listing"}
      </button>
    </form>
  );
}
