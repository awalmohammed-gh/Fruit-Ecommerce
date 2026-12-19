/**
 * Seller business profile page (Phase 9), at /seller/:slug/profile: the public profile shoppers see on
 * /vendors/:slug (description, location, category, logo and cover photo), edited with the admin form components.
 * The business name is shown but locked: GreenFarm approved it, and changing it means contacting GreenFarm.
 * Saving a self-registered seller's profile for the first time is what lets the business start selling.
 * There is no website customisation or template choice, as the Phase 9 brief requires.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: settings:write). Children: PageHeader, Panel, ImageField
 * (with the seller's own upload call), Notice. State: form (the editable fields), errors, serverError, saving,
 * uploading. Hooks: useSellerWorkspace (the business and reload, so the sidebar and readiness update after saving).
 * API: PATCH /api/vendors/:slug/profile; POST /api/vendors/:slug/uploads/profile-image for the logo and
 * …/uploads/cover-image for the cover image (recommended 1600 × 600; size limits in utils/uploadRules.ts).
 * States: inline field errors, a server error notice, saving and uploading (the save button waits for uploads),
 * a toast once saved. Not reusable outside the seller workspace.
 *
 * Security: the server checks settings:write, validates every field and image address, refuses a changed business
 * name (409) and stores uploads under this business's own image folder. Nothing here is trusted by the server.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRightIcon, LoaderCircleIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import { Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { sellerApi } from "../../frontApisRoute/vendors";
import ImageField from "../admin/settings/ImageField";
import pages from "../admin/pages.module.css";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

interface ProfileForm { description: string; location: string; businessCategory: string; logo: string; coverImage: string }
type ProfileErrors = Partial<Record<keyof ProfileForm, string>>;

/** The required fields, checked before sending (the server checks them again). */
function check(form: ProfileForm): ProfileErrors {
  const errors: ProfileErrors = {};
  if (!form.description.trim()) errors.description = "Describe your business for shoppers.";
  if (!form.location.trim()) errors.location = "Enter your city or region.";
  if (!form.businessCategory.trim()) errors.businessCategory = "Enter what your business sells.";
  return errors;
}

export default function SellerBusinessProfile() {
  const { seller, reload } = useSellerWorkspace();
  const [form, setForm] = useState<ProfileForm>({
    description: seller.description ?? "", location: seller.location ?? "", businessCategory: seller.businessCategory ?? "",
    logo: seller.logo ?? "", coverImage: seller.coverImage ?? "",
  });
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(0);
  const firstSave = seller.selfService && !seller.profileCompletedAt;

  const set = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => {
    setForm(current => ({ ...current, [key]: value }));
    setErrors(current => ({ ...current, [key]: undefined }));
    setServerError("");
  };
  const busy = (active: boolean) => setUploading(count => Math.max(0, count + (active ? 1 : -1)));
  const fieldProps = (key: keyof ProfileForm) => ({
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `profile-${key}-error` : undefined,
  });
  const fieldError = (key: keyof ProfileForm) => errors[key] ? <span id={`profile-${key}-error`} className={ui.hint} role="alert" style={{ color: "var(--gf-danger)" }}>{errors[key]}</span> : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = check(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await sellerApi.saveProfile(seller.slug, {
        businessName: seller.name,
        description: form.description.trim(), location: form.location.trim(), businessCategory: form.businessCategory.trim(),
        logo: form.logo, coverImage: form.coverImage,
      });
      toast.success(firstSave ? "Profile saved. You can now list products." : "Business profile saved");
      reload();
    } catch (error) {
      setServerError(errorMessage(error, "Unable to save the profile"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.page}>
      <PageHeader title="Business profile" description="What shoppers see on your public seller page."
        actions={seller.status === "approved" ? <Link to={`/vendors/${seller.slug}`} className={`${ui.button} ${ui.secondary}`}>View public page <ArrowUpRightIcon aria-hidden="true" /></Link> : undefined} />
      {firstSave && <Notice tone="info">Complete and save your profile to start listing products.</Notice>}

      <form onSubmit={submit} noValidate className={pages.stack16}>
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <Panel title="About the business" description="Shown at the top of your seller page and on your directory card.">
          <div className={ui.formGrid}>
            <div className={`${ui.field} ${ui.span2}`}>
              <label className={ui.label} htmlFor="profile-name">Business name <span className={ui.optional}>(locked)</span></label>
              <input id="profile-name" className={ui.input} value={seller.name} readOnly aria-describedby="profile-name-hint" />
              <span id="profile-name-hint" className={ui.hint}>GreenFarm approved this name. Contact GreenFarm to change it.</span>
            </div>
            <div className={`${ui.field} ${ui.span2}`}>
              <label className={ui.label} htmlFor="profile-description">Description</label>
              <textarea id="profile-description" className={ui.textarea} maxLength={1000} value={form.description} onChange={event => set("description", event.target.value)}
                placeholder="What you grow or make, and what makes it special." {...fieldProps("description")} />
              {fieldError("description") || <span className={ui.hint}>{form.description.length}/1000</span>}
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="profile-location">City or region</label>
              <input id="profile-location" className={ui.input} maxLength={120} value={form.location} onChange={event => set("location", event.target.value)}
                placeholder="e.g. Accra, Greater Accra" {...fieldProps("location")} />
              {fieldError("location")}
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="profile-category">Business category</label>
              <input id="profile-category" className={ui.input} maxLength={80} value={form.businessCategory} onChange={event => set("businessCategory", event.target.value)}
                placeholder="e.g. Fresh vegetables" {...fieldProps("businessCategory")} />
              {fieldError("businessCategory")}
            </div>
          </div>
        </Panel>

        <Panel title="Photos" description="JPG, PNG or WebP. Both are optional; without a cover, your shop shows GreenFarm's default banner.">
          <div className={pages.stack16}>
            <ImageField label="Logo" optional value={form.logo} onChange={url => set("logo", url)} recommended={{ width: 400, height: 400 }}
              note="Shown as a rounded square on your directory card and seller page." onBusy={busy} uploadedHint="Save the profile to use it."
              category="vendor-logo" upload={(file, onProgress) => sellerApi.uploadImage(seller.slug, "profile", file, onProgress)} />
            <ImageField label="Cover image" optional value={form.coverImage} onChange={url => set("coverImage", url)} recommended={{ width: 1600, height: 600 }}
              note="The wide banner at the top of your seller page." onBusy={busy} uploadedHint="Save the profile to use it."
              category="vendor-cover" upload={(file, onProgress) => sellerApi.uploadImage(seller.slug, "cover", file, onProgress)} />
          </div>
        </Panel>

        <div className={pages.inlineStatus} style={{ justifyContent: "flex-end" }}>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={saving || uploading > 0}>
            {saving && <LoaderCircleIcon aria-hidden="true" className={ui.spin} />}
            {uploading > 0 ? "Uploading…" : saving ? "Saving…" : "Save profile"}
          </button>
        </div>
      </form>
    </div>
  );
}
