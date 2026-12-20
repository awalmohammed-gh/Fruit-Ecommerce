/**
 * Selling units (bag, olonka, crate...): the list sellers choose from, and its management by GreenFarm staff.
 * Module: catalogue API. list: GET /api/selling-units, the units in use (public names only), for the product forms.
 * manage, create and update: /api/admin/selling-units, which the server allows with the categories permission.
 * A unit is switched off, never deleted: products and orders that use it keep working.
 * Used by hooks/useSellingUnits.ts and pages/admin/AdminSellingUnits.tsx.
 */
import { apiRequest } from "./client";
import type { SellingUnit } from "../utils/optionForm";

export type UnitCategory = "weight" | "volume" | "individual" | "packaging" | "market" | "grouped";
export interface ManagedUnit extends SellingUnit { category: UnitCategory; isActive: boolean; sortOrder: number; builtIn: boolean; productCount: number }
export interface UnitFields { name: string; abbreviation: string; category: UnitCategory; isActive: boolean; sortOrder?: number }

export const sellingUnitsApi = {
  list: () => apiRequest<{ units: SellingUnit[] }>("/selling-units"),
  manage: () => apiRequest<{ units: ManagedUnit[] }>("/admin/selling-units"),
  create: (fields: UnitFields) => apiRequest<{ message: string }>("/admin/selling-units", { method: "POST", body: JSON.stringify(fields) }),
  update: (code: string, fields: Partial<UnitFields>) =>
    apiRequest<{ message: string }>(`/admin/selling-units/${encodeURIComponent(code)}`, { method: "PATCH", body: JSON.stringify(fields) }),
};
