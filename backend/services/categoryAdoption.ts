/**
 * Moves the store from its older categories to GreenFarm's main categories (config/mainCategories.ts).
 * Module: catalogue maintenance. Dependencies: Category, Product, VendorActivity, config/mainCategories.
 * Interactions: run only by the operator script scripts/adoptMainCategories.ts (never by a request), and by tests.
 *
 * What it does, and nothing more:
 *   - creates any main category that doesn't exist yet, and turns any inactive main category back on;
 *   - moves each listing in an older category to its main category (mainCategoryFor), GreenFarm's and sellers' alike,
 *     without touching anything else on the listing (price, text, review state, "last updated" time);
 *   - hides each older category once no listing uses it (isActive: false). Nothing is ever deleted.
 * Listings with no main category (e.g. personal care) are reported and left alone, and so is their category.
 * Every change is listed in the returned record, so restoreCategoryAdoption can put it back.
 *
 * Security / vendor isolation: an operator tool with full database access. A seller's listing that moves gets a
 * "product-updated" entry in that seller's activity log, so the change is never silent to them.
 */
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import VendorActivity from '../models/VendorActivity.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { mainCategories, mainCategoryFor, mainCategorySlugs } from '../config/mainCategories.js';

export interface ListingMove { id: string; name: string; seller: string | null; from: string; to: string }
export interface AdoptionPlan {
  create: string[];
  reactivate: string[];
  moves: ListingMove[];
  /** Listings with no main category: left in their category, which then stays visible. */
  unplaced: { id: string; name: string; category: string }[];
  hide: string[];
}
export interface AdoptionRecord extends AdoptionPlan { database: string; appliedAt: string; createdIds: string[] }

/**
 * Works out the change without writing anything.
 * @returns the categories to create, reactivate and hide, and each listing's move. Reads Category and Product.
 */
export async function planCategoryAdoption(): Promise<AdoptionPlan> {
  const [categories, products] = await Promise.all([
    Category.find().select('slug isActive').lean(),
    Product.find({ category: { $nin: [...mainCategorySlugs] } }).select('name category vendorId').lean(),
  ]);
  const existing = new Map(categories.map(category => [category.slug, category.isActive !== false]));
  const moves: ListingMove[] = [];
  const unplaced: AdoptionPlan['unplaced'] = [];
  for (const product of products) {
    const to = mainCategoryFor(product.category, product.name);
    const seller = product.vendorId && !product.vendorId.equals(GREENFARM_VENDOR_ID) ? String(product.vendorId) : null;
    if (to) moves.push({ id: String(product._id), name: product.name, seller, from: product.category, to });
    else unplaced.push({ id: String(product._id), name: product.name, category: product.category });
  }
  const stillUsed = new Set(unplaced.map(item => item.category));
  return {
    create: mainCategories.filter(category => !existing.has(category.slug)).map(category => category.slug),
    reactivate: mainCategories.filter(category => existing.get(category.slug) === false).map(category => category.slug),
    moves,
    unplaced,
    hide: categories.filter(category => !mainCategorySlugs.has(category.slug) && category.isActive !== false && !stillUsed.has(category.slug))
      .map(category => category.slug).sort(),
  };
}

/**
 * Applies a plan in one transaction. Call planCategoryAdoption first, show it, then apply that same plan.
 * @param plan from planCategoryAdoption.
 * @param actor written in sellers' activity logs, e.g. "GreenFarm category update".
 * @returns the record of what changed (save it: restoreCategoryAdoption needs it).
 * @throws when a listing moved between planning and applying (nothing is written then).
 * Writes Category (create, isActive), Product (category only, timestamps untouched) and VendorActivity.
 */
export async function applyCategoryAdoption(plan: AdoptionPlan, actor: string): Promise<AdoptionRecord> {
  const createdIds: string[] = [];
  await mongoose.connection.transaction(async session => {
    createdIds.length = 0;
    for (const slug of plan.create) {
      const category = mainCategories.find(item => item.slug === slug)!;
      const [created] = await Category.create([{ ...category, isActive: true }], { session });
      createdIds.push(String(created!._id));
    }
    if (plan.reactivate.length) await Category.updateMany({ slug: { $in: plan.reactivate } }, { $set: { isActive: true } }, { session });
    for (const move of plan.moves) {
      const result = await Product.updateOne({ _id: move.id, category: move.from }, { $set: { category: move.to } }, { session, timestamps: false });
      if (!result.modifiedCount) throw new Error(`${move.name} (${move.id}) is no longer in ${move.from}. Plan again.`);
      if (move.seller) await VendorActivity.create([{ vendorId: move.seller, actor, action: 'product-updated', targetProductId: move.id }], { session });
    }
    if (plan.hide.length) {
      if (await Product.exists({ category: { $in: plan.hide } }).session(session)) throw new Error('A category to hide still has listings. Plan again.');
      await Category.updateMany({ slug: { $in: plan.hide } }, { $set: { isActive: false } }, { session });
    }
  });
  return { ...plan, database: mongoose.connection.name, appliedAt: new Date().toISOString(), createdIds };
}

/**
 * Undoes an applied change: listings that still sit where it put them go back, hidden categories come back, and
 * the categories it created or turned on are hidden again (never deleted), except those with listings in them: a listing
 * added since the change would otherwise vanish from its category page.
 * @returns how many listings went back. Writes Category and Product.
 * @throws when the record is for another database.
 */
export async function restoreCategoryAdoption(record: AdoptionRecord) {
  if (record.database !== mongoose.connection.name) throw new Error(`The record is for ${record.database}, but this is ${mongoose.connection.name}.`);
  let restored = 0;
  await mongoose.connection.transaction(async session => {
    restored = 0;
    for (const move of record.moves) {
      const result = await Product.updateOne({ _id: move.id, category: move.to }, { $set: { category: move.from } }, { session, timestamps: false });
      restored += result.modifiedCount;
    }
    await Category.updateMany({ slug: { $in: record.hide } }, { $set: { isActive: true } }, { session });
    const added = [...record.create, ...record.reactivate];
    const used = await Product.distinct('category', { category: { $in: added } }).session(session);
    await Category.updateMany({ slug: { $in: added.filter(slug => !used.includes(slug)) } }, { $set: { isActive: false } }, { session });
  });
  return restored;
}
