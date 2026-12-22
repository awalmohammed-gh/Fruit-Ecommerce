/**
 * Product types (Rice, Eggs, Liquid milk...) and the subcategories they belong to: what the product forms read, and
 * their management by GreenFarm staff.
 * Module: catalogue API. list: GET /api/product-types, everything a form needs in one answer (public, active ones only).
 * summary: GET /api/product-types/summary, how many products each subcategory and type has, for the category
 * menus and the Categories page.
 * manage and the rest: /api/admin/product-types, which the server allows with the categories permission and records.
 * Nothing is deleted: a type or subcategory is switched off, and products that have it keep it.
 * Used by hooks/useProductTypes.ts and pages/admin/AdminProductTypes.tsx.
 */
import { apiRequest } from "./client";
import type { OptionPreset, ProductCatalogue, ProductType, Subcategory } from "../utils/productTypes";
import type { SizeKind } from "../utils/sellingOptions";

interface Managed { isActive: boolean; sortOrder: number; builtIn: boolean }
export type ManagedSubcategory = Subcategory & Managed;
export type ManagedType = ProductType & Managed & { productCount: number };
export interface TypeFields { name: string; subcategory: string; units: string[]; sizes: SizeKind[]; item: string; words: string[]; presets: OptionPreset[]; isActive: boolean }

/** By subcategory code. */
export type SubcategorySummary = Record<string, { count: number }>;
/** By type code; only types with products. image is a product's own photo, or "". */
export type TypeSummary = Record<string, { count: number; image: string }>;

const json = (method: string, body: object) => ({ method, body: JSON.stringify(body) });
const at = (code: string) => encodeURIComponent(code);
export const productTypesApi = {
  list: () => apiRequest<ProductCatalogue>("/product-types"),
  summary: () => apiRequest<{ subcategories: SubcategorySummary; types?: TypeSummary }>("/product-types/summary"),
  manage: () => apiRequest<{ subcategories: ManagedSubcategory[]; types: ManagedType[]; withoutType: number }>("/admin/product-types"),
  create: (fields: TypeFields) => apiRequest<{ message: string }>("/admin/product-types", json("POST", fields)),
  /** A type never moves to another subcategory. */
  update: (code: string, fields: Omit<TypeFields, "subcategory">) => apiRequest<{ message: string }>(`/admin/product-types/${at(code)}`, json("PATCH", fields)),
  createSubcategory: (fields: { name: string; category: string }) => apiRequest<{ message: string }>("/admin/product-types/subcategories", json("POST", fields)),
  updateSubcategory: (code: string, fields: { name?: string; isActive?: boolean }) =>
    apiRequest<{ message: string }>(`/admin/product-types/subcategories/${at(code)}`, json("PATCH", fields)),
};
