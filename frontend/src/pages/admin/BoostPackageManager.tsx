/**
 * BoostPackageManager: the Super Admin's Package Management on the Boosts page. Module: pages/admin (Marketing).
 * Parent: AdminBoosts.tsx.
 * - Sellers can buy boosts (on or off), and how many product boosts one seller may have at a time.
 * - Two tabs, Product Boost and Store Boost, each with its packages in the order sellers see them: move up or down, on
 *   sale or not, edit, remove, how many were sold, and Add a package.
 * Every change is saved at once. The settings are one record, so each save sends all of them, with the version this page
 * showed: a change made meanwhile in another window is never overwritten (the server refuses, and the page reloads).
 * Each package says where its boosts are shown, chosen in BoostPackageDialog.tsx.
 * Props: settings, sold (paid boosts by package ID), onHome (which rows the home page shows now), onSaved (the settings the server saved), onStale (load them again).
 * API: boostsApi.saveSettings. The server checks the Super Admin and every value again.
 */
import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Badge from "../../components/admin/Badge";
import { Segmented } from "../../components/admin/Filters";
import { ConfirmDialog } from "../../components/admin/Modal";
import Panel from "../../components/admin/Panel";
import { Notice } from "../../components/admin/States";
import toast, { errorMessage } from "../../components/toast/toast";
import ui from "../../components/admin/ui.module.css";
import { boostsApi, type BoostKind, type BoostPackage, type BoostSettings, type BoostSettingsInput, type SoldPackages } from "../../frontApisRoute/boosts";
import { placeLabel } from "../../utils/boostPlaces";
import { movePackage, putPackage } from "../../utils/boostPackageList";
import BoostPackageDialog from "./BoostPackageDialog";
import { money, plural } from "./lib/format";
import styles from "./BoostPackageManager.module.css";

const MOST = 8;
const LISTS = { product: "packages", store: "storePackages" } as const;

interface BoostPackageManagerProps { settings: BoostSettings; sold: SoldPackages; onHome: Record<BoostKind, boolean>; onSaved: (settings: BoostSettings) => void; onStale: () => void }

export default function BoostPackageManager({ settings, sold, onHome, onSaved, onStale }: BoostPackageManagerProps) {
  const [kind, setKind] = useState<BoostKind>("product");
  const [max, setMax] = useState(String(settings.maxPerSeller));
  const [editing, setEditing] = useState<{ pack: BoostPackage | null } | null>(null);
  const [removing, setRemoving] = useState<BoostPackage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = settings[LISTS[kind]] ?? [];

  /** Saves everything with one change. Returns whether it was saved. */
  const save = async (change: Partial<BoostSettingsInput>, done: string) => {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      const saved = await boostsApi.saveSettings({
        enabled: settings.enabled, maxPerSeller: settings.maxPerSeller, packages: settings.packages, storePackages: settings.storePackages ?? [],
        seenUpdatedAt: settings.updatedAt ?? null, ...change,
      });
      toast.success(done);
      onSaved(saved.settings);
      return true;
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save the boost packages"));
      onStale();
      return false;
    } finally {
      setBusy(false);
    }
  };
  const saveList = (next: BoostSettingsInput["packages"], done: string) => save({ [LISTS[kind]]: next }, done);
  const open = (pack: BoostPackage | null) => { setError(""); setEditing({ pack }); };

  return (
    <Panel title="Package Management" description="Only you, the Super Admin, can change these. Every change is saved at once, and a boost keeps the price and places it was bought with.">
      <div className={styles.manager}>
        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>Sellers can buy boosts</span><span className={ui.cellSecondary}>Off: nobody can buy one. Boosts already running keep running.</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={settings.enabled} disabled={busy}
            onChange={(event) => { const enabled = event.target.checked; void save({ enabled }, enabled ? "Sellers can buy boosts now" : "Boosts are off"); }} />
        </label>
        <form className={styles.limit} onSubmit={(event) => { event.preventDefault(); void save({ maxPerSeller: Number(max) }, "Limit saved"); }}>
          <label className={ui.field}>
            <span className={ui.label}>Product boosts one seller may have at a time</span>
            <input type="number" className={ui.input} min={1} max={20} step={1} value={max} disabled={busy} onChange={(event) => setMax(event.target.value)} />
          </label>
          <button type="submit" className={`${ui.button} ${ui.secondary}`} disabled={busy || max === String(settings.maxPerSeller)}>Save limit</button>
          <span className={ui.hint}>Running or waiting for payment, from 1 to 20. A store can have one Store Boost at a time.</span>
        </form>

        <div className={styles.bar}>
          <Segmented label="Kind of package" value={kind} onChange={(next) => { setError(""); setKind(next); }} options={[
            { value: "product", label: `Product Boost (${settings.packages.length})` }, { value: "store", label: `Store Boost (${settings.storePackages?.length ?? 0})` },
          ]} />
          <button type="button" className={`${ui.button} ${ui.primary}`} disabled={busy || list.length >= MOST} onClick={() => open(null)}><PlusIcon size={16} aria-hidden /> Add a package</button>
        </div>
        <p className={ui.hint} style={{ margin: 0 }}>Sellers see the packages in this order{list.length >= MOST ? `. You have ${MOST}, the most there can be` : ""}.</p>
        {error && !editing && <Notice tone="error">{error}</Notice>}
        {!list.length && <p className={styles.empty}>No {kind === "store" ? "Store" : "Product"} Boost packages yet. Add the first one.</p>}
        {list.length > 0 && (
          <ol className={styles.list}>
            {list.map((pack, index) => {
              const onSale = pack.active !== false;
              return (
                <li key={pack._id} className={styles.row} data-off={!onSale || undefined}>
                  <div className={styles.move}>
                    <button type="button" className={ui.iconButton} title="Move up" aria-label={`Move ${pack.name} up`} disabled={busy || index === 0} onClick={() => { void saveList(movePackage(list, index, -1), "Order saved"); }}><ArrowUpIcon aria-hidden /></button>
                    <button type="button" className={ui.iconButton} title="Move down" aria-label={`Move ${pack.name} down`} disabled={busy || index === list.length - 1} onClick={() => { void saveList(movePackage(list, index, 1), "Order saved"); }}><ArrowDownIcon aria-hidden /></button>
                  </div>
                  <div className={styles.main}>
                    <span className={styles.name}>{pack.name} {pack.recommended && <Badge tone="success">Recommended</Badge>}</span>
                    {pack.description && <span className={ui.cellSecondary}>{pack.description}</span>}
                    <span className={styles.facts}><strong>{money(pack.price)}</strong> <span>{plural(pack.days, "day")}</span> <span>{sold[kind][pack._id] ?? 0} sold</span></span>
                    <span className={ui.cellSecondary}>Shown: {placeLabel(kind, pack.places)}</span>
                  </div>
                  <label className={styles.sale}>
                    <span className={ui.cellSecondary}>{onSale ? "On sale" : "Not on sale"}</span>
                    <input type="checkbox" role="switch" className={ui.switch} aria-label={`${pack.name} on sale`} checked={onSale} disabled={busy}
                      onChange={(event) => { const active = event.target.checked; void saveList(list.map((entry, at) => (at === index ? { ...entry, active } : entry)), active ? `${pack.name} is on sale` : `${pack.name} is no longer on sale`); }} />
                  </label>
                  <div className={styles.actions}>
                    <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy} aria-label={`Edit ${pack.name}`} onClick={() => open(pack)}><PencilIcon size={14} aria-hidden /> Edit</button>
                    <button type="button" className={ui.iconButton} title="Remove" aria-label={`Remove ${pack.name}`} disabled={busy} onClick={() => { setError(""); setRemoving(pack); }}><Trash2Icon aria-hidden /></button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {editing && (
        <BoostPackageDialog kind={kind} pack={editing.pack} homeShown={onHome[kind]} busy={busy} error={error} onClose={() => { setError(""); setEditing(null); }}
          onSave={(pack) => {
            // Found again by ID: the list may have been loaded again since the dialog opened.
            const index = pack._id ? list.findIndex((entry) => entry._id === pack._id) : null;
            if (index === -1) { setError("This package was removed somewhere else. Close this and add it again if you still want it."); return; }
            void saveList(putPackage(list, index, pack), index === null ? `${pack.name} added` : `${pack.name} saved`).then((ok) => { if (ok) setEditing(null); });
          }} />
      )}
      <ConfirmDialog open={!!removing} title={`Remove ${removing?.name ?? ""}?`} confirmLabel="Remove package" busy={busy}
        message="Sellers can't buy it any more, and its number sold is no longer shown here. Boosts already bought keep running and stay in your income. To hide it for a while, switch off On sale instead."
        onClose={() => setRemoving(null)}
        onConfirm={() => { if (removing) void saveList(list.filter((entry) => entry._id !== removing._id), `${removing.name} removed`).then(() => setRemoving(null)); }} />
    </Panel>
  );
}
