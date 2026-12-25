/**
 * Seller settings page (Phase 9), at /seller/:slug/settings, in two sections shown by permission:
 * - Inventory (settings:read to view, settings:write to change): the low-stock threshold used by the inventory,
 *   products and overview pages.
 * - Team (members:invite, owners only by default): everyone with access, their role and what it allows; invite a
 *   GreenFarm account by email, change a staff member's role, or remove their access.
 * Pending invitations are not listed: the server never says whether an email belongs to an account, so the team list
 * shows people once they accept. For the same reason an invitation is cancelled by typing its email again.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: settings:read or members:invite). Children: PageHeader,
 * Panel, DataTable, Badge, ActionMenu, Modal, ConfirmDialog, Notice, ErrorState; InventorySettings, TeamSettings and
 * the invite and role dialogs below. Hooks: useSellerWorkspace, useResource, useCustomerAuth (to mark "You").
 * API: GET/PATCH /api/vendors/:slug/settings, GET /api/vendors/:slug/members,
 * POST /api/vendors/:slug/members/invitations (and /cancel), PATCH /api/vendors/:slug/members/:memberId.
 * States: loading, error with retry, an empty team, read-only threshold without settings:write, saving states on
 * every dialog, and toasts for results. Not reusable outside the seller workspace.
 *
 * Security: the server checks each permission, scopes members and settings to this business, refuses changes to the
 * owner and validates every role and email. The invite answer is the same whether or not the email has an account.
 */
import { useState, type FormEvent } from "react";
import { BoxesIcon, LoaderCircleIcon, MailPlusIcon, MailXIcon, PencilIcon, UserMinusIcon, UsersIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Badge from "../../components/admin/Badge";
import ActionMenu from "../../components/admin/ActionMenu";
import Modal, { ConfirmDialog } from "../../components/admin/Modal";
import { ErrorState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import { sellerApi, type SellerMember, type SellerStaffRole } from "../../frontApisRoute/vendors";
import pages from "../admin/pages.module.css";
import { STAFF_ROLES, accessSummary, roleLabel } from "./lib/team";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

const ROLE_ORDER: SellerStaffRole[] = ["manager", "catalog", "fulfilment"];

/**
 * The low-stock threshold. Props: slug, canWrite (settings:write). State: value, saving, error.
 * API: GET and PATCH /api/vendors/:slug/settings.
 */
function InventorySettings({ slug, canWrite }: { slug: string; canWrite: boolean }) {
  const settings = useResource(`seller-settings:${slug}`, () => sellerApi.settings(slug));
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const saved = settings.data?.settings.lowStockThreshold;
  const shown = value ?? (saved !== undefined ? String(saved) : "");
  const number = Number(shown);
  const valid = Number.isInteger(number) && number >= 1 && number <= 100000;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) { setError("Enter a whole number from 1 to 100000."); return; }
    setSaving(true);
    try {
      const result = await sellerApi.saveSettings(slug, number);
      settings.update(() => result);
      setValue(null);
      toast.success("Low-stock level saved");
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save the setting"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel icon={BoxesIcon} title="Stock" description="When a product's stock falls below this level, it shows as low stock across your workspace.">
      {settings.error ? <ErrorState message={settings.error} onRetry={settings.reload} /> : (
        <form onSubmit={submit} noValidate className={pages.stack16}>
          <div className={ui.formGrid}>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="low-stock">Low stock below</label>
              <input id="low-stock" className={`${ui.input} ${ui.num}`} type="number" min={1} max={100000} step={1} inputMode="numeric"
                value={shown} disabled={!settings.data || !canWrite} aria-invalid={error ? true : undefined} aria-describedby="low-stock-hint"
                onChange={event => { setValue(event.target.value); setError(""); }} />
              {error ? <span id="low-stock-hint" className={ui.hint} role="alert" style={{ color: "var(--gf-danger)" }}>{error}</span>
                : <span id="low-stock-hint" className={ui.hint}>{canWrite ? "Units. For example, 10 marks 9 or fewer as low." : "Your role can view this setting but not change it."}</span>}
            </div>
          </div>
          {canWrite && (
            <div>
              <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={saving || value === null || Number(value) === saved}>
                {saving && <LoaderCircleIcon aria-hidden="true" className={ui.spin} />}{saving ? "Saving…" : "Save"}
              </button>
            </div>
          )}
        </form>
      )}
    </Panel>
  );
}

/** A role choice with each role's description, used by the invite and change-role dialogs. */
function RolePicker({ value, onChange }: { value: SellerStaffRole; onChange: (role: SellerStaffRole) => void }) {
  return (
    <fieldset className={pages.stack16} style={{ border: 0, margin: 0, padding: 0, minWidth: 0, gap: 8 }}>
      <legend className={ui.label} style={{ marginBottom: 8 }}>Role</legend>
      {ROLE_ORDER.map(role => (
        <label key={role} className={ui.switchRow} style={{ cursor: "pointer" }}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>{STAFF_ROLES[role].label}</span><span className={ui.cellSecondary}>{STAFF_ROLES[role].description}</span></span>
          <input type="radio" name="staff-role" value={role} checked={value === role} onChange={() => onChange(role)} />
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Invites a GreenFarm account by email, or cancels an invitation nobody accepted yet (`cancelling`).
 * Props: slug, cancelling, onClose. State: email, role, saving, error, sent (the email it was done for).
 */
function InviteDialog({ slug, cancelling, onClose }: { slug: string; cancelling: boolean; onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<SellerStaffRole>("fulfilment");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Enter an email address."); return; }
    setSaving(true);
    try {
      if (cancelling) await sellerApi.cancelInvitation(slug, email.trim());
      else await sellerApi.invite(slug, email.trim(), role, STAFF_ROLES[role].permissions);
      setSent(email.trim());
    } catch (failure) {
      setError(errorMessage(failure, cancelling ? "Unable to cancel the invitation" : "Unable to send the invitation"));
    } finally {
      setSaving(false);
    }
  };

  if (sent) return (
    <Modal open onClose={onClose} title={cancelling ? "Invitation cancelled" : "Invitation sent"}
      footer={<button type="button" className={`${ui.button} ${ui.primary}`} onClick={onClose}>Done</button>}>
      {cancelling
        ? <p style={{ margin: 0 }}>If an invitation was waiting for <strong>{sent}</strong>, they can no longer accept it. Someone who already joined is still in your team list: remove their access there.</p>
        : <p style={{ margin: 0 }}>If <strong>{sent}</strong> has a GreenFarm account, the invitation appears on their seller page for 7 days. They join your team when they accept it. Chose the wrong role? Invite them again with the right one. Wrong person? Use “Cancel an invitation”.</p>}
    </Modal>
  );

  return (
    <Modal open busy={saving} onClose={onClose} title={cancelling ? "Cancel an invitation" : "Invite a team member"}
      description={cancelling ? "For someone who hasn't accepted yet. Type the email you invited." : "They need a GreenFarm account. They'll see the invitation when they sign in."}
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>{cancelling ? "Keep it" : "Cancel"}</button>
        <button type="submit" form="invite-form" className={`${ui.button} ${cancelling ? ui.danger : ui.primary}`} disabled={saving}>
          {saving && <LoaderCircleIcon aria-hidden="true" className={ui.spin} />}{cancelling ? (saving ? "Cancelling…" : "Cancel invitation") : saving ? "Sending…" : "Send invitation"}
        </button>
      </>}>
      <form id="invite-form" onSubmit={submit} noValidate className={pages.stack16}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="invite-email">Email address</label>
          <input id="invite-email" className={ui.input} type="email" autoComplete="off" maxLength={254} value={email}
            onChange={event => { setEmail(event.target.value); setError(""); }} aria-invalid={error ? true : undefined} aria-describedby={error ? "invite-error" : undefined} />
          {error && <span id="invite-error" className={ui.hint} role="alert" style={{ color: "var(--gf-danger)" }}>{error}</span>}
        </div>
        {!cancelling && <RolePicker value={role} onChange={setRole} />}
      </form>
    </Modal>
  );
}

/** Changes an active staff member's role. Props: slug, member, onClose, onSaved. State: role, saving, error. */
function RoleDialog({ slug, member, onClose, onSaved }: { slug: string; member: SellerMember; onClose: () => void; onSaved: () => void }) {
  const [role, setRole] = useState<SellerStaffRole>(member.role === "owner" ? "manager" : member.role);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setSaving(true);
    try {
      await sellerApi.changeMember(slug, member._id, { role, permissions: STAFF_ROLES[role].permissions });
      toast.success(`${member.name || member.email} is now ${STAFF_ROLES[role].label.toLowerCase()} staff`);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to change the role"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open busy={saving} onClose={onClose} title="Change role" description={`For ${member.name || member.email}. The change applies straight away.`}
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => void save()} disabled={saving}>
          {saving && <LoaderCircleIcon aria-hidden="true" className={ui.spin} />}{saving ? "Saving…" : "Save role"}
        </button>
      </>}>
      <div className={pages.stack16}>
        {error && <Notice tone="error">{error}</Notice>}
        <RolePicker value={role} onChange={setRole} />
      </div>
    </Modal>
  );
}

/**
 * The team list and its actions. Props: slug. State: inviting (or cancelling an invitation), changing (the member whose role is changing),
 * removing (the member losing access), busy. API: the members endpoints.
 */
function TeamSettings({ slug }: { slug: string }) {
  const { user } = useCustomerAuth();
  const members = useResource(`seller-members:${slug}`, () => sellerApi.members(slug));
  const [inviting, setInviting] = useState<"send" | "cancel" | null>(null);
  const [changing, setChanging] = useState<SellerMember | null>(null);
  const [removing, setRemoving] = useState<SellerMember | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await sellerApi.changeMember(slug, removing._id, { status: "revoked" });
      toast.success(`${removing.name || removing.email} no longer has access`);
      setRemoving(null);
      members.reload();
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to remove access"));
    } finally {
      setBusy(false);
    }
  };

  const inviteButton = (small = false) => (
    <button type="button" className={`${ui.button} ${ui.primary} ${small ? ui.small : ""}`} onClick={() => setInviting("send")}>
      <MailPlusIcon aria-hidden="true" /> Invite
    </button>
  );

  const columns: Column<SellerMember>[] = [
    {
      key: "person", header: "Person", primary: true, render: member => (
        <div className={ui.cellStack}>
          <span className={ui.cellPrimary}>{member.name || member.email}{user?.email && user.email === member.email ? " (you)" : ""}</span>
          {member.name && <span className={ui.cellSecondary}>{member.email}</span>}
        </div>
      ),
    },
    { key: "role", header: "Role", render: member => <Badge tone={member.role === "owner" ? "info" : "neutral"} dot={false}>{roleLabel(member.role)}</Badge> },
    { key: "access", header: "Can use", render: member => <span className={ui.cellSecondary}>{member.active ? accessSummary(member).join(" · ") : "No access"}</span> },
    { key: "status", header: "Status", render: member => member.active ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Removed</Badge> },
    {
      key: "actions", header: "", align: "right", render: member => member.role === "owner" || !member.active ? null : (
        <ActionMenu label={`Actions for ${member.name || member.email}`} actions={[
          { label: "Change role", icon: PencilIcon, onSelect: () => setChanging(member) },
          { label: "Remove access", icon: UserMinusIcon, danger: true, separated: true, onSelect: () => setRemoving(member) },
        ]} />
      ),
    },
  ];

  return (
    <Panel flush icon={UsersIcon} title="Team" description="People who can work in this business. Invitations show here once they're accepted." actions={<div className={styles.teamButtons}>
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setInviting("cancel")}><MailXIcon aria-hidden="true" /> Cancel an invitation</button>
      {inviteButton()}
    </div>}>
      <DataTable
        label="Team members"
        columns={columns}
        rows={members.data?.members ?? null}
        rowKey={member => member._id}
        loading={members.loading}
        error={members.error}
        onRetry={members.reload}
        empty={{ icon: UsersIcon, title: "Just you so far", text: "Invite staff to help with products or orders.", action: inviteButton(true) }}
      />
      {inviting && <InviteDialog slug={slug} cancelling={inviting === "cancel"} onClose={() => setInviting(null)} />}
      {changing && <RoleDialog slug={slug} member={changing} onClose={() => setChanging(null)} onSaved={() => { setChanging(null); members.reload(); }} />}
      <ConfirmDialog open={!!removing} busy={busy} onClose={() => setRemoving(null)} onConfirm={() => void remove()}
        title="Remove access?" confirmLabel="Remove access"
        message={<><strong>{removing?.name || removing?.email}</strong> will lose access to this business straight away. You can invite them again later.</>} />
    </Panel>
  );
}

export default function SellerSettings() {
  const { seller } = useSellerWorkspace();
  const can = (permission: string) => seller.permissions.includes(permission);
  return (
    <div className={styles.page}>
      <PageHeader title="Settings" description="How your workspace works, and who can use it." />
      {can("settings:read") && <InventorySettings slug={seller.slug} canWrite={can("settings:write")} />}
      {can("members:invite") && <TeamSettings slug={seller.slug} />}
    </div>
  );
}
