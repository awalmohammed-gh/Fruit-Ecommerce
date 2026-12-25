/** Choices the "more" menus of both delivery tables share. Module: pages/admin/delivery (WaitingTable, TrackingTable). */
import { CopyIcon, PhoneIcon } from "lucide-react";
import toast from "../../../components/toast/toast";
import type { MenuAction } from "../../../components/admin/ActionMenu";

export const copyNumber = (number: string): MenuAction => ({
  label: "Copy order number", icon: CopyIcon, onSelect: () => void navigator.clipboard.writeText(number).then(() => toast.success(`#${number} copied`), () => toast.error("Your browser didn't allow copying")),
});
export const call = (label: string, phone: string): MenuAction => ({ label, icon: PhoneIcon, onSelect: () => { window.location.href = `tel:${phone.replace(/[^\d+]/g, "")}`; } });
