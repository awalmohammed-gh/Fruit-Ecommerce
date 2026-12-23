/**
 * The Brands tab of Admin → Brand Advertising: the list, adding and editing (BrandForm.tsx), and suspending one, which stops
 * all its adverts at once. The Super Admin can delete a brand that has no campaigns. Module: pages/admin/brands.
 * Props: brands (newest first), campaigns (to know which brands have one), onChanged (load the lists again).
 */
import { useState } from "react";
import { BanIcon, BuildingIcon, CircleCheckIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import ActionMenu from "../../../components/admin/ActionMenu";
import Badge from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import { ConfirmDialog } from "../../../components/admin/Modal";
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { brandsApi, type Brand, type Campaign } from "../../../frontApisRoute/brands";
import { date } from "../lib/format";
import BrandForm from "./BrandForm";

export default function BrandsTab({ brands, campaigns, onChanged }: { brands: Brand[]; campaigns: Campaign[]; onChanged: () => void }) {
  const superAdmin = useAdminAuth().admin?.platformRole === "super-admin";
  const [deleting, setDeleting] = useState<Brand | null>(null);
  const [editing, setEditing] = useState<Brand | "new" | null>(null);
  const [suspending, setSuspending] = useState<Brand | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<{ message: string }>) => {
    if (busy) return;
    setBusy(true);
    try {
      toast.success((await action()).message);
      setSuspending(null);
      setDeleting(null);
      onChanged();
    } catch (failure) { toast.error(errorMessage(failure, "Unable to change the brand")); } finally { setBusy(false); }
  };
  const setStatus = (brand: Brand, status: Brand["status"]) => run(() => brandsApi.setBrandStatus(brand._id, status));
  const columns: Column<Brand>[] = [
    { key: "name", header: "Brand", primary: true, render: (brand) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{brand.name}</span>{brand.business && <span className={ui.cellSecondary}>{brand.business}</span>}</div> },
    { key: "contact", header: "Contact", render: (brand) => <div className={ui.cellStack}><span>{brand.contactName}</span><span className={ui.cellSecondary}>{brand.phone}</span><span className={ui.cellSecondary}>{brand.email}</span></div> },
    { key: "status", header: "Status", render: (brand) => <Badge tone={brand.status === "active" ? "success" : "danger"}>{brand.status === "active" ? "Active" : "Suspended"}</Badge> },
    { key: "added", header: "Added", optional: true, render: (brand) => date(brand.createdAt) },
    { key: "actions", header: "", align: "right", render: (brand) => <ActionMenu label={`Actions for ${brand.name}`} actions={[
      { label: "Edit", icon: PencilIcon, onSelect: () => setEditing(brand) },
      brand.status === "active" ? { label: "Suspend", icon: BanIcon, danger: true, separated: true, onSelect: () => setSuspending(brand) } : { label: "Make active again", icon: CircleCheckIcon, onSelect: () => { void setStatus(brand, "active"); } },
      ...(superAdmin && !campaigns.some((campaign) => campaign.brand._id === brand._id) ? [{ label: "Delete", icon: Trash2Icon, danger: true, onSelect: () => setDeleting(brand) }] : []),
    ]} /> },
  ];
  return (
    <Panel flush title="Brands" description="Businesses that advertise. They don't need a GreenFarm account."
      actions={<button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing("new")}><PlusIcon aria-hidden="true" /> Add brand</button>}>
      <DataTable label="Brands" columns={columns} rows={brands} rowKey={(brand) => brand._id} empty={{ icon: BuildingIcon, title: "No brands yet", text: "Add a brand first, then create its campaign." }} />
      {editing && <BrandForm brand={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={onChanged} />}
      <ConfirmDialog open={!!suspending} title={`Suspend ${suspending?.name ?? ""}?`} message="All its adverts stop at once. You can make it active again later." confirmLabel="Suspend" busy={busy}
        onClose={() => setSuspending(null)} onConfirm={() => { if (suspending) void setStatus(suspending, "suspended"); }} />
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.name ?? ""}?`} message="It has no campaigns, so it is erased for good with its contact details. You can't bring it back." confirmLabel="Delete brand" busy={busy}
        onClose={() => setDeleting(null)} onConfirm={() => { if (deleting) void run(() => brandsApi.deleteBrand(deleting._id)); }} />
    </Panel>
  );
}
