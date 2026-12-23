/**
 * BoostPackageDialog: adds or changes one boost package, with the card sellers will see beside it. Module: pages/admin
 * (Marketing). Parent: BoostPackageManager.tsx (Super Admin only).
 * Props: kind, pack (null: a new one), busy, error (the server's answer), onSave, onClose.
 * No requests here. Where it is shown and the benefits come from utils/boostPackages.ts and can't be typed, so a package
 * never promises more than GreenFarm does.
 */
import { useState } from "react";
import BoostPackageCard, { PackageGrid } from "../../components/admin/BoostPackageCard";
import FormDialog, { NumberField, TextField } from "../../components/admin/FormDialog";
import ui from "../../components/admin/ui.module.css";
import type { BoostKind, PackageInput } from "../../frontApisRoute/boosts";
import { BOOST_COVERS, packageBenefits } from "../../utils/boostPackages";
import { packageProblem } from "../../utils/boostPackageList";
import styles from "./BoostPackageManager.module.css";

interface BoostPackageDialogProps {
  kind: BoostKind; pack: PackageInput | null; busy: boolean; error: string;
  onSave: (pack: PackageInput) => void; onClose: () => void;
}

export default function BoostPackageDialog({ kind, pack, busy, error, onSave, onClose }: BoostPackageDialogProps) {
  const [name, setName] = useState(pack?.name ?? "");
  const [description, setDescription] = useState(pack?.description ?? "");
  const [days, setDays] = useState(pack ? String(pack.days) : "7");
  const [price, setPrice] = useState(pack ? String(pack.price) : "");
  const [recommended, setRecommended] = useState(!!pack?.recommended);
  const [active, setActive] = useState(pack?.active !== false);
  // Shown after the first try, so an empty new form doesn't start with a complaint.
  const [tried, setTried] = useState(false);
  const problem = packageProblem({ name, days, price });
  const save = () => {
    setTried(true);
    if (!problem) onSave({ ...(pack?._id && { _id: pack._id }), name: name.trim(), description: description.trim(), days: Number(days), price: Number(price), recommended, active });
  };
  return (
    <FormDialog wide title={pack ? `Edit ${pack.name}` : `New ${kind === "store" ? "Store" : "Product"} Boost package`} submitLabel={pack ? "Save package" : "Add package"}
      description="Boosts already bought keep the price and days they were bought with." busy={busy} error={(tried && problem) || error} onClose={onClose} onSubmit={save}>
      <div className={styles.editor}>
        <div className={styles.fields}>
          <TextField label="Name" value={name} onChange={setName} max={40} placeholder={kind === "store" ? "e.g. Store week" : "e.g. One week"} disabled={busy} autoFocus={!pack} />
          <TextField label="Short description (optional)" value={description} onChange={setDescription} max={120} lines={2} placeholder="e.g. Good for a new product" disabled={busy} hint="Who it suits, in a few words. Don't promise sales or places." />
          <div className={styles.pair}>
            <NumberField label="Days" unit="days" value={days} onChange={setDays} disabled={busy} hint="1 to 60" />
            <NumberField label="Price" unit="GHS" value={price} onChange={setPrice} disabled={busy} hint="Paid once" />
          </div>
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>Recommended</span><span className={ui.cellSecondary}>A badge on this card. Only one package in each tab has it.</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={recommended} disabled={busy} onChange={(event) => setRecommended(event.target.checked)} />
          </label>
          <label className={ui.switchRow}>
            <span className={ui.cellStack}><span className={ui.cellPrimary}>On sale</span><span className={ui.cellSecondary}>Off: sellers don't see it.</span></span>
            <input type="checkbox" role="switch" className={ui.switch} checked={active} disabled={busy} onChange={(event) => setActive(event.target.checked)} />
          </label>
        </div>
        <div className={styles.preview}>
          <span className={ui.label}>What sellers see</span>
          {/* A picture of the card only: its button does nothing here. */}
          <div inert>
            <PackageGrid label="Preview">
              <BoostPackageCard blocked={false} covers={BOOST_COVERS[kind]} benefits={packageBenefits(kind)} onSelect={() => undefined}
                pack={{ _id: "preview", name: name.trim() || "Package name", description: description.trim(), days: Number(days) || 0, price: Number(price) || 0, recommended }} />
            </PackageGrid>
          </div>
        </div>
      </div>
    </FormDialog>
  );
}
