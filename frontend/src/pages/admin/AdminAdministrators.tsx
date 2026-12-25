/**
 * Admin "Administrators & Permissions" page (/admin/administrators, Phase 14): the platform super admin adds
 * administrators, gives each one a job (Finance, Delivery...; lib/staffJobs.ts) or exact permissions, which decide their
 * dashboard and menu, deactivates or reactivates them, resets a forgotten password (the
 * administrator must choose a new one at next sign-in) and signs them out everywhere. Recent account changes are listed
 * below. Module: platform administration.
 *
 * Hooks: useAdminAuth (only the super admin sees the page), useResource (the administrators and the change history).
 * API calls: administratorsApi (list, activity, create, update, revokeSessions). Children: PageHeader, Panel, Modal,
 * Badge and the shared Loading/Error/Empty states. Every change asks for confirmation or happens in a dialog.
 *
 * Security: display only. The server allows these calls only for the super admin (configured on the server, never
 * chosen here), validates every permission against its allowlist, records each change (PlatformAccessEvent) and
 * signs the changed administrator out so new permissions apply at once. The super admin's own account can't be
 * listed or changed here.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { KeyRoundIcon, LogOutIcon, PencilIcon, PlusIcon, PowerIcon, ShieldCheckIcon, UserCogIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Modal, { ConfirmDialog } from "../../components/admin/Modal";
import Badge from "../../components/admin/Badge";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import toast, { errorMessage } from "../../components/toast/toast";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { PLATFORM_PERMISSIONS, administratorsApi, type Administrator, type AdministratorEvent } from "../../frontApisRoute/platformAdmin";
import { date } from "./lib/format";
import { visibleAdminNavigation } from "./lib/navigation";
import { STAFF_JOBS, extraPermissions, jobsOf, toggleJob } from "./lib/staffJobs";
import type { AdminAccount } from "../../frontApisRoute/auth";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminAdministrators.module.css";

const permissionLabel = Object.fromEntries(PLATFORM_PERMISSIONS.map((permission) => [permission.key, permission.label]));
const EVENT_LABEL: Record<AdministratorEvent["action"], string> = {
  created: "Added", changed: "Access changed", "credentials-reset": "Password reset", "sessions-revoked": "Signed out everywhere",
};

/** The menu a person with these permissions gets, from the menu itself, so the preview is always right. */
const pagesFor = (permissions: string[]) => visibleAdminNavigation({ platformRole: "platform-admin", mustChangePassword: false, mustTurnOnSecondStep: false, permissions } as AdminAccount)
  .flatMap((section) => section.items).map((item) => item.label);

/** One card per job, and what the person will see. Props: value (chosen permission keys), onChange. */
function JobChoice({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const jobs = jobsOf(value);
  return (
    <>
      <fieldset className={styles.permissions}>
        <legend className={ui.label}>What will they be in charge of?</legend>
        {STAFF_JOBS.map((job) => (
          <label key={job.key} className={styles.permission}>
            <input type="checkbox" checked={jobs.includes(job)} onChange={() => onChange(toggleJob(value, job))} />
            <span><strong>{job.name}</strong><small>{job.does}</small></span>
          </label>
        ))}
      </fieldset>
      <p className={ui.hint} role="status">{value.length
        ? <><strong>{jobs.length === 1 ? `They get a ${jobs[0]!.name} dashboard.` : "They get a dashboard for this work."}</strong> Their menu: {pagesFor(value).join(", ")}.</>
        : "Choose one or more. Each person gets a dashboard and a menu with only their own work."}</p>
      <details open={extraPermissions(value).length > 0 || undefined}>
        <summary className={styles.exact}>Choose exact permissions instead</summary>
        <PermissionChecklist value={value} onChange={onChange} />
      </details>
    </>
  );
}

/** Checkboxes for every platform permission. Props: value (chosen keys), onChange. */
function PermissionChecklist({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const toggle = (key: string) => onChange(value.includes(key) ? value.filter((entry) => entry !== key) : [...value, key]);
  return (
    <fieldset className={styles.permissions}>
      <legend className={ui.label}>Permissions</legend>
      {PLATFORM_PERMISSIONS.map((permission) => (
        <label key={permission.key} className={styles.permission}>
          <input type="checkbox" checked={value.includes(permission.key)} onChange={() => toggle(permission.key)} />
          <span><strong>{permission.label}</strong><small>{permission.description}</small></span>
        </label>
      ))}
    </fieldset>
  );
}

type Dialog = { kind: "add" } | { kind: "access"; admin: Administrator } | { kind: "password"; admin: Administrator } | null;

/** The dialogs for adding an administrator, changing access and resetting a password. */
function AdministratorDialog({ dialog, onClose, onSaved }: { dialog: Dialog; onClose: () => void; onSaved: () => void }) {
  const editing = dialog && dialog.kind !== "add" ? dialog.admin : null;
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [permissions, setPermissions] = useState<string[]>(editing?.permissions ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!dialog) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (dialog.kind !== "access" && password.length < 8) { setError("The temporary password needs at least 8 characters."); return; }
    if (dialog.kind === "add" && !permissions.length) { setError("Choose what they will be in charge of."); return; }
    setBusy(true);
    try {
      if (dialog.kind === "add") {
        await administratorsApi.create({ fullName: fullName.trim(), email: email.trim(), temporaryPassword: password, permissions });
        toast.success(`${fullName.trim()} can now sign in with the temporary password`);
      } else if (dialog.kind === "access") {
        await administratorsApi.update(dialog.admin._id, { permissions });
        toast.success(`${dialog.admin.fullName}'s access was updated`);
      } else {
        await administratorsApi.update(dialog.admin._id, { temporaryPassword: password });
        toast.success(`${dialog.admin.fullName} must choose a new password at next sign-in`);
      }
      onSaved();
      onClose();
    } catch (failure) {
      setError(errorMessage(failure, "That change didn't save"));
    } finally {
      setBusy(false);
    }
  };

  const title = dialog.kind === "add" ? "Add an administrator" : dialog.kind === "access" ? `Access for ${dialog.admin.fullName}` : `Reset ${dialog.admin.fullName}'s password`;
  const description = dialog.kind === "add"
    ? "They sign in with the temporary password and must choose their own before doing anything else."
    : dialog.kind === "access"
      ? "Changes apply straight away: they are signed out and sign in again with the new access."
      : "Give them this temporary password privately. They must choose a new one when they sign in, and are signed out now.";
  return (
    <Modal open onClose={onClose} busy={busy} wide={dialog.kind !== "password"} title={title} description={description}
      footer={<>
        <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" form="administrator-form" className={`${ui.button} ${ui.primary}`} disabled={busy}>
          {busy ? "Saving…" : dialog.kind === "add" ? "Add administrator" : dialog.kind === "access" ? "Save access" : "Reset password"}
        </button>
      </>}>
      <form id="administrator-form" onSubmit={submit} className={styles.form}>
        {error && <p role="alert" className={`${ui.notice} ${ui.noticeError}`}>{error}</p>}
        {dialog.kind === "add" && <>
          <label className={ui.field}><span className={ui.label}>Full name</span>
            <input className={ui.input} value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={100} required autoComplete="off" /></label>
          <label className={ui.field}><span className={ui.label}>Email</span>
            <input className={ui.input} type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required autoComplete="off" /></label>
        </>}
        {dialog.kind !== "access" && (
          <label className={ui.field}><span className={ui.label}>Temporary password</span>
            <input className={ui.input} type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required autoComplete="new-password" />
            <span className={ui.hint}>At least 8 characters. Share it privately; it works only until they choose their own.</span></label>
        )}
        {dialog.kind !== "password" && <JobChoice value={permissions} onChange={(next) => { setPermissions(next); setError(""); }} />}
      </form>
    </Modal>
  );
}

/** A sign-out or (de)activation waiting for the super admin to confirm it. */
interface PendingChange { title: string; message: string; confirmLabel: string; tone: "danger" | "primary"; action: () => Promise<unknown>; done: string }

/** One administrator: who, status, permissions and the actions. */
function AdministratorRow({ admin, onEdit, onChanged }: { admin: Administrator; onEdit: (dialog: Dialog) => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  // Phase 15: changes are confirmed in the workspace's ConfirmDialog instead of the browser's confirm box.
  const [pending, setPending] = useState<PendingChange | null>(null);
  const confirm = async () => {
    if (busy || !pending) return;
    setBusy(true);
    try {
      await pending.action();
      toast.success(pending.done);
      onChanged();
    } catch (failure) {
      toast.error(errorMessage(failure, "That change didn't save"));
    } finally {
      setBusy(false);
      setPending(null);
    }
  };
  return (
    <li className={styles.row}>
      <div className={styles.who}>
        <span className={styles.avatar} aria-hidden="true">{admin.fullName.charAt(0).toUpperCase()}</span>
        <div>
          <p className={styles.name}>{admin.fullName}</p>
          <p className={styles.email}>{admin.email}</p>
          <p className={styles.badges}>
            <Badge tone={admin.isActive ? "success" : "neutral"}>{admin.isActive ? "Active" : "Deactivated"}</Badge>
            {admin.mustChangePassword && <Badge tone="warning">Must choose a password</Badge>}
            <span className={styles.seen}>{admin.lastLoginAt ? `Last signed in ${date(admin.lastLoginAt, true)}` : "Never signed in"}</span>
          </p>
        </div>
      </div>
      <ul className={styles.chips} aria-label={`What ${admin.fullName} is in charge of`}>
        {admin.permissions.length
          ? <>
            {jobsOf(admin.permissions).map((job) => <li key={job.key} className={styles.job}>{job.name}</li>)}
            {extraPermissions(admin.permissions).map((permission) => <li key={permission}>{permissionLabel[permission] ?? permission}</li>)}
          </>
          : <li className={styles.none}>No permissions</li>}
      </ul>
      <div className={styles.actions}>
        <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy} onClick={() => onEdit({ kind: "access", admin })}><PencilIcon aria-hidden="true" />Access</button>
        <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy} onClick={() => onEdit({ kind: "password", admin })}><KeyRoundIcon aria-hidden="true" />Reset password</button>
        <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy}
          onClick={() => setPending({ title: `Sign ${admin.fullName} out?`, message: "They are signed out on every device and have to sign in again.", confirmLabel: "Sign out everywhere", tone: "danger",
            action: () => administratorsApi.revokeSessions(admin._id), done: `${admin.fullName} was signed out everywhere` })}>
          <LogOutIcon aria-hidden="true" />Sign out
        </button>
        <button type="button" className={`${ui.button} ${admin.isActive ? ui.dangerOutline : ui.secondary} ${ui.small}`} disabled={busy}
          onClick={() => setPending(admin.isActive
            ? { title: `Deactivate ${admin.fullName}?`, message: "They are signed out and can't sign in until reactivated.", confirmLabel: "Deactivate", tone: "danger",
              action: () => administratorsApi.update(admin._id, { active: false }), done: `${admin.fullName} was deactivated` }
            : { title: `Reactivate ${admin.fullName}?`, message: "They can sign in again with the permissions they had.", confirmLabel: "Reactivate", tone: "primary",
              action: () => administratorsApi.update(admin._id, { active: true }), done: `${admin.fullName} was reactivated` })}>
          <PowerIcon aria-hidden="true" />{admin.isActive ? "Deactivate" : "Reactivate"}
        </button>
      </div>
      <ConfirmDialog open={pending !== null} title={pending?.title ?? ""} message={pending?.message ?? ""}
        confirmLabel={pending?.confirmLabel ?? "Confirm"} tone={pending?.tone ?? "danger"} busy={busy}
        onConfirm={() => { void confirm(); }} onClose={() => setPending(null)} />
    </li>
  );
}

export default function AdminAdministrators() {
  const { admin } = useAdminAuth();
  const superAdmin = admin?.platformRole === "super-admin";
  const [reloadKey, setReloadKey] = useState(0);
  const list = useResource(superAdmin ? `administrators:${reloadKey}` : null, () => administratorsApi.list());
  const history = useResource(superAdmin ? `administrator-activity:${reloadKey}` : null, () => administratorsApi.activity());
  const [dialog, setDialog] = useState<Dialog>(null);
  const [more, setMore] = useState<Administrator[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const refresh = () => { setMore([]); setCursor(undefined); setReloadKey((key) => key + 1); };

  if (!superAdmin) {
    return <>
      <PageHeader title="Administrators & Permissions" description="Who can work in the GreenFarm admin, and what each person may do." />
      <EmptyState icon={UserCogIcon} title="Only the super admin manages administrators" text="Ask the super admin if your access needs to change." />
    </>;
  }
  const administrators = [...(list.data?.administrators ?? []), ...more];
  const next = cursor === undefined ? list.data?.nextCursor ?? null : cursor;
  const nameOf = new Map(administrators.map((entry) => [entry._id, entry.fullName || entry.email]));
  const loadMore = async () => {
    if (!next) return;
    try {
      const page = await administratorsApi.list(next);
      setMore((current) => [...current, ...page.administrators]);
      setCursor(page.nextCursor);
    } catch (failure) {
      toast.error(errorMessage(failure, "We couldn't load more administrators"));
    }
  };

  return (
    <div className={styles.page}>
      <PageHeader title="Administrators & Permissions" description="Who can work in the GreenFarm admin, and what each person may do."
        actions={<button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setDialog({ kind: "add" })}><PlusIcon aria-hidden="true" />Add administrator</button>} />
      <Panel icon={ShieldCheckIcon} title="You are the super admin" description="Your account is set on the server and has every permission. Only you can see this page.">
        <p className={styles.note}>
          Choose what each person is in charge of. They get a dashboard and a menu with only that work. Every change is recorded and signs them out, so new
          access applies at once. Their actions appear on the <Link to="/admin/audit-log">Audit Logs</Link>.
        </p>
      </Panel>
      <Panel flush title="Administrators" description={list.data ? `${administrators.length}${next ? "+" : ""} ${administrators.length === 1 ? "administrator" : "administrators"}` : undefined}>
        {list.error && !list.data ? <ErrorState message={list.error} onRetry={list.reload} />
          : !list.data ? <LoadingState label="Loading administrators" />
          : !administrators.length ? <EmptyState icon={UserCogIcon} title="No other administrators yet" text="Add one to share the work. You choose exactly what they can do." />
          : <>
            <ul className={styles.list}>{administrators.map((entry) => <AdministratorRow key={entry._id} admin={entry} onEdit={setDialog} onChanged={refresh} />)}</ul>
            {next && <div className={styles.footer}><button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => void loadMore()}>Show more</button></div>}
          </>}
      </Panel>
      <Panel flush title="Recent account changes" description="The newest 100 changes to administrator accounts.">
        {history.error && !history.data ? <ErrorState message={history.error} onRetry={history.reload} />
          : !history.data ? <LoadingState label="Loading changes" />
          : !history.data.activity.length ? <EmptyState icon={UserCogIcon} title="No changes yet" text="Adding an administrator or changing their access will be listed here." />
          : <ul className={styles.history}>{history.data.activity.map((event) => (
            <li key={event._id}>
              <span><strong>{EVENT_LABEL[event.action]}</strong>: {nameOf.get(event.operatorId) ?? "an administrator"}</span>
              <span className={styles.seen}>{event.actorEmail} · {date(event.createdAt, true)}</span>
            </li>
          ))}</ul>}
      </Panel>
      <AdministratorDialog key={dialog ? `${dialog.kind}:${dialog.kind === "add" ? "" : dialog.admin._id}` : "closed"} dialog={dialog} onClose={() => setDialog(null)} onSaved={refresh} />
    </div>
  );
}
