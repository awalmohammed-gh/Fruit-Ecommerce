/**
 * ProfileSettings: Settings → Profile information: the operator's own photo, name and phone number, with their role and
 * last sign-in. Module: pages/admin/settings. Props: onDirty (reports unsaved changes to SettingsPage).
 */
import { useEffect, useState, type FormEvent } from "react";
import { LoaderCircleIcon, SaveIcon, UserRoundIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import Badge from "../../../components/admin/Badge";
import { Notice } from "../../../components/admin/States";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { date } from "../lib/format";
import ImageField from "./ImageField";
import type { ReportDirty } from "./SettingsPage";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

export default function ProfileSettings({ onDirty }: { onDirty: ReportDirty }) {
  const { admin, updateProfile } = useAdminAuth();
  const [draft, setDraft] = useState({ fullName: admin?.fullName ?? "", phone: admin?.phone ?? "", avatar: admin?.avatar ?? "" });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const dirty = draft.fullName !== (admin?.fullName ?? "") || draft.phone !== (admin?.phone ?? "") || draft.avatar !== (admin?.avatar ?? "");

  useEffect(() => onDirty("profile", dirty), [dirty, onDirty]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || uploading) return;
    setSaving(true); setError("");
    try {
      await updateProfile(draft);
      toast.success("Profile updated successfully");
    } catch (failure) {
      const message = errorMessage(failure, "Unable to update your profile");
      setError(message); toast.error(message);
    } finally { setSaving(false); }
  };

  return (
    <Panel icon={UserRoundIcon} title="Profile information" description="These details belong to your management account only.">
      <form onSubmit={submit} className={s.fields}>
        <fieldset disabled={saving} className={s.personalFields}>
          <ImageField label="Profile photo" uploadedHint="Save your profile to use this profile photo." value={draft.avatar} onChange={(avatar) => setDraft((previous) => ({ ...previous, avatar }))} onBusy={setUploading} recommended={{ width: 400, height: 400 }} optional fit="cover" />
          <div className={ui.formGrid}>
            <div className={ui.field}><label htmlFor="admin-full-name" className={ui.label}>Full name</label><input id="admin-full-name" required maxLength={100} autoComplete="name" className={ui.input} value={draft.fullName} onChange={(event) => setDraft({ ...draft, fullName: event.target.value })} /></div>
            <div className={ui.field}><label htmlFor="admin-phone" className={ui.label}>Phone number <span className={ui.optional}>(optional)</span></label><input id="admin-phone" type="tel" maxLength={25} autoComplete="tel" className={ui.input} value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} /></div>
            <div className={`${ui.field} ${ui.span2}`}><label htmlFor="admin-email" className={ui.label}>Email</label><input id="admin-email" className={ui.input} value={admin?.email ?? ""} readOnly /><p className={ui.hint}>Your sign-in email is managed by your technical administrator.</p></div>
          </div>
        </fieldset>
        <div className={s.profileMetadata}>
          <span>Role <Badge tone="neutral">{admin?.platformRole === "super-admin" ? "Platform super admin" : "Platform admin"}</Badge></span>
          <span>Status <Badge tone={admin?.isActive ? "success" : "neutral"}>{admin?.isActive ? "Active" : "Inactive"}</Badge></span>
          {admin?.lastLoginAt && <span>Last login <strong>{date(admin.lastLoginAt, true)}</strong></span>}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className={s.personalActions}><button type="submit" className={`${ui.button} ${ui.primary}`} disabled={saving || uploading || !dirty}>
          {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />} {saving ? "Saving…" : "Save profile"}
        </button></div>
      </form>
    </Panel>
  );
}
