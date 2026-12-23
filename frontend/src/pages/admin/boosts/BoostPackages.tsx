/**
 * BoostPackages: the packages sellers can buy, in two tabs (Product Boosts and Store Boosts) and in the order sellers see
 * them. Module: pages/admin (Marketing). Parent: AdminBoosts.tsx.
 * - The Super Admin (saver given) adds, edits, moves and deletes packages and puts them on sale or not; every change is
 *   saved at once (useBoostSettings.ts). Other staff only read them.
 * Props: settings, sold (paid boosts by package ID), onHome (which rows the home page shows now), saver.
 * State: the tab, the package being edited and the one about to be deleted.
 */
import { useState } from "react";
import { LayersIcon, PlusIcon } from "lucide-react";
import { ConfirmDialog } from "../../../components/admin/Modal";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import type { BoostKind, BoostPackage, BoostSettings, PackageInput, SoldPackages } from "../../../frontApisRoute/boosts";
import { movePackage, putPackage } from "../../../utils/boostPackageList";
import BoostPackageDialog from "../BoostPackageDialog";
import PackageRow, { type PackageControls } from "./PackageRow";
import Pills from "./Pills";
import SectionCard from "./SectionCard";
import type { SettingsSaver } from "./useBoostSettings";
import styles from "./boosts.module.css";

/** The most packages in one tab; the server refuses more. */
const MOST = 8;
const LISTS = { product: "packages", store: "storePackages" } as const;
const KIND_NAME: Record<BoostKind, string> = { product: "Product Boost", store: "Store Boost" };

interface BoostPackagesProps { settings: BoostSettings; sold: SoldPackages; onHome: Record<BoostKind, boolean>; saver: SettingsSaver | null }

export default function BoostPackages({ settings, sold, onHome, saver }: BoostPackagesProps) {
  const [kind, setKind] = useState<BoostKind>("product");
  const [editing, setEditing] = useState<{ pack: BoostPackage | null } | null>(null);
  const [deleting, setDeleting] = useState<BoostPackage | null>(null);
  // The package being edited was deleted meanwhile in another window.
  const [missing, setMissing] = useState(false);
  const list = settings[LISTS[kind]] ?? [];
  const isFull = list.length >= MOST;
  const busy = saver?.busy ?? false;
  const error = saver?.errorIn("packages") ?? "";

  const saveList = async (next: PackageInput[], done: string) => (saver ? saver.save("packages", { [LISTS[kind]]: next }, done) : false);
  const edit = (pack: BoostPackage | null) => { saver?.clearError(); setMissing(false); setEditing({ pack }); };
  const closeEditor = () => { saver?.clearError(); setEditing(null); };

  const saveEdited = async (pack: PackageInput) => {
    // Found again by ID: the list may have been loaded again since the dialog opened.
    const index = pack._id ? list.findIndex((entry) => entry._id === pack._id) : null;
    if (index === -1) { setMissing(true); return; }
    if (await saveList(putPackage(list, index, pack), index === null ? `${pack.name} added` : `${pack.name} saved`)) setEditing(null);
  };
  const controlsFor = (pack: BoostPackage, index: number): PackageControls => ({
    busy, isFirst: index === 0, isLast: index === list.length - 1,
    onMove: (by) => { void saveList(movePackage(list, index, by), "Order saved"); },
    onSale: (active) => { void saveList(list.map((entry) => (entry._id === pack._id ? { ...entry, active } : entry)), active ? `${pack.name} is on sale` : `${pack.name} is no longer on sale`); },
    onEdit: () => edit(pack),
    onDelete: () => { saver?.clearError(); setDeleting(pack); },
  });

  return (
    <SectionCard title="Boost packages" description={saver ? "What sellers can buy. A boost keeps the price and places it was bought with." : "What sellers can buy. The Super Admin sets these."} icon={LayersIcon}
      action={saver && <button type="button" className={`${ui.button} ${ui.primary} ${styles.add}`} disabled={busy || isFull} onClick={() => edit(null)}><PlusIcon aria-hidden="true" /> Add package</button>}>
      <div className={styles.packageBar}>
        <Pills label="Kind of package" value={kind} onChange={(next) => { saver?.clearError(); setKind(next); }} options={[
          { value: "product", label: `Product Boosts (${settings.packages.length})` }, { value: "store", label: `Store Boosts (${settings.storePackages?.length ?? 0})` },
        ]} />
        <p>Sellers see them in this order.{isFull && ` ${MOST} is the most there can be.`}</p>
      </div>
      {error && !editing && <Notice tone="error">{error}</Notice>}
      {list.length === 0 && <p className={styles.noPackages}>No {KIND_NAME[kind]} packages yet.{saver && " Add the first one, so sellers have something to buy."}</p>}
      {list.length > 0 && <ol className={styles.packages}>
        {list.map((pack, index) => <PackageRow key={pack._id} kind={kind} pack={pack} sold={sold[kind][pack._id] ?? 0} controls={saver ? controlsFor(pack, index) : undefined} />)}
      </ol>}

      {editing && <BoostPackageDialog kind={kind} pack={editing.pack} homeShown={onHome[kind]} busy={busy} onClose={closeEditor} onSave={(pack) => { void saveEdited(pack); }}
        error={missing ? "This package was deleted somewhere else. Close this and add it again if you still want it." : error} />}
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.name ?? ""}?`} confirmLabel="Delete package" busy={busy}
        message="Sellers can't buy it any more, and its number sold is no longer shown here. Boosts already bought keep running and stay in your income. To hide it for a while, switch off On sale instead."
        onClose={() => setDeleting(null)}
        onConfirm={() => { if (deleting) void saveList(list.filter((entry) => entry._id !== deleting._id), `${deleting.name} deleted`).then(() => setDeleting(null)); }} />
    </SectionCard>
  );
}
