/**
 * QuickActions: the coloured shortcuts beside the Delivery Assignments table. Module: pages/admin/delivery.
 * Giving orders away is only offered to staff who may (canGive); everyone here may see the map. A shortcut with nothing
 * to do is off and says so.
 */
import { ChevronRightIcon, MapIcon, MapPinnedIcon, RefreshCcwIcon, UsersRoundIcon, ZapIcon } from "lucide-react";
import styles from "./delivery.module.css";

export type Quick = "bulk" | "area" | "failed" | "map";
interface Props { canGive: boolean; waiting: number; issues: number; chosen: number; onOpen: (action: Quick) => void }

export default function QuickActions({ canGive, waiting, issues, chosen, onOpen }: Props) {
  const actions = [
    ...(canGive ? [
      { key: "bulk" as const, icon: UsersRoundIcon, label: "Bulk Assign Riders", note: chosen ? `The ${chosen} you chose` : "Give out several orders", off: !waiting },
      { key: "area" as const, icon: MapPinnedIcon, label: "Auto-Assign by Area", note: "Riders who live where the orders go", off: !waiting },
      { key: "failed" as const, icon: RefreshCcwIcon, label: "Reassign Failed Deliveries", note: issues ? "Try again with another rider" : "Nothing failed", off: !issues },
    ] : []),
    { key: "map" as const, icon: MapIcon, label: "View Delivery Map", note: "Riders on the road now", off: false },
  ];
  return (
    <section className={styles.side} aria-labelledby="quick-title">
      <h2 id="quick-title"><ZapIcon aria-hidden="true" />Quick Actions</h2>
      <div className={styles.quick}>
        {actions.map(({ key, icon: Icon, label, note, off }) => (
          <button key={key} type="button" data-action={key} disabled={off} onClick={() => onOpen(key)}>
            <Icon aria-hidden="true" /><span><b>{label}</b><small>{note}</small></span><ChevronRightIcon aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  );
}
