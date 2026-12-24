/** The icon of each step staff can take with an order; the row menu and Bulk Actions show the same ones. Module: pages/admin/orders. */
import { BanIcon, CheckCheckIcon, PackageCheckIcon, type LucideIcon } from "lucide-react";
import type { OrderStep } from "../lib/orderPage";

export const STEP_ICON: Record<OrderStep["status"], LucideIcon> = { Confirmed: CheckCheckIcon, Packed: PackageCheckIcon, Cancelled: BanIcon };
