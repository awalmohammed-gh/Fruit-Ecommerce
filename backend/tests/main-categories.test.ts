/**
 * GreenFarm's main categories and the move from the older set, against an isolated in-memory MongoDB replica set
 * (never the real database). Covers where each older listing goes, that only the category changes, that sellers
 * are told in their activity log, that nothing is deleted, and that the change can be undone.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { openDatabase, prepareDatabase } from '../config/database.js';
import { mainCategories, mainCategoryFor } from '../config/mainCategories.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import VendorActivity from '../models/VendorActivity.js';
import { applyCategoryAdoption, planCategoryAdoption, restoreCategoryAdoption } from '../services/categoryAdoption.js';

let db: MongoMemoryReplSet | undefined;
before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_main_categories_test'), undefined, { autoIndex: false });
  await prepareDatabase();
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('the main categories are the eleven GreenFarm departments, with fixed slugs', () => {
  assert.deepEqual(mainCategories.map(category => category.name), [
    'Vegetables & Herbs', 'Fresh Fruits', 'Tubers, Roots & Plantain', 'Grains, Cereals & Legumes', 'Meat & Poultry',
    'Fish & Seafood', 'Dairy & Eggs', 'Cooking Ingredients', 'Packaged Foods & Provisions', 'Beverages', 'Bakery & Snacks',
  ]);
  for (const category of mainCategories) assert.match(category.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

test('listings from the older categories find their main category', () => {
  const cases: [string, string, string | null][] = [
    ['fruits-vegetables', 'Grapes 500g', 'fresh-fruits'], ['fruits-vegetables', 'Mango 1 kg', 'fresh-fruits'],
    ['fruits-vegetables', 'Tomato 1 kg', 'vegetables-herbs'], ['fruits-vegetables', 'Spinach 500g', 'vegetables-herbs'],
    ['fruits-vegetables', 'Potato 500g', 'tubers-roots-plantain'], ['fruits-vegetables', 'Ripe Plantain', 'tubers-roots-plantain'],
    ['pantry-staples', 'Wheat Flour 5kg', 'cooking-ingredients'], ['pantry-staples', 'Basmati Rice 5kg', 'grains-cereals-legumes'],
    ['pantry-staples', 'Organic Quinoa 500g', 'grains-cereals-legumes'], ['pantry-staples', 'Maggi Noodles 280g', 'packaged-foods-provisions'],
    ['pantry-staples', 'Knorr Cup Soup 70g', 'packaged-foods-provisions'], ['meat-seafood', 'Tilapia 1kg', 'fish-seafood'],
    ['meat-seafood', 'Chicken thighs', 'meat-poultry'], ['bakery', 'Brown Bread 400g', 'bakery-snacks'],
    ['snacks', 'Plantain chips', 'bakery-snacks'], ['snacks-drinks', 'Orange juice 1L', 'beverages'],
    ['dairy-eggs', 'Eggs 12 pcs', 'dairy-eggs'], ['beverages', 'Sprite 1.5L', 'beverages'],
    ['personal-care', 'Shea butter soap', null], ['baby-care', 'Nappies', null],
  ];
  for (const [category, name, expected] of cases) assert.equal(mainCategoryFor(category, name), expected, `${name} in ${category}`);
});

test('the move changes only categories, tells sellers, hides emptied categories and can be undone', async () => {
  await Category.create([
    { name: 'Fruits & Vegetables', slug: 'fruits-vegetables' }, { name: 'Pantry Staples', slug: 'pantry-staples' },
    { name: 'Dairy & Eggs', slug: 'dairy-eggs' }, { name: 'Personal Care', slug: 'personal-care' }, { name: 'Baby Care', slug: 'baby-care' },
    { name: 'Beverages', slug: 'beverages', isActive: false },
  ]);
  const seller = new mongoose.Types.ObjectId();
  const base = { description: 'Fresh', price: 10, unit: 'kg', image: 'https://example.com/a.webp', stock: 5 };
  const [mango, flour, eggs, soap] = await Product.create([
    { ...base, name: 'Mango 1 kg', category: 'fruits-vegetables', vendorId: GREENFARM_VENDOR_ID },
    { ...base, name: 'Wheat Flour 5kg', category: 'pantry-staples', vendorId: seller, moderationStatus: 'pending', publicationStatus: 'published' },
    { ...base, name: 'Eggs 12 pcs', category: 'dairy-eggs', vendorId: GREENFARM_VENDOR_ID },
    { ...base, name: 'Shea soap', category: 'personal-care', vendorId: GREENFARM_VENDOR_ID },
  ]);
  const updatedAt = (await Product.findById(flour!._id).lean())!.updatedAt;

  const plan = await planCategoryAdoption();
  assert.deepEqual(plan.reactivate, ['beverages']);
  assert.equal(plan.create.length, 9); // all but dairy-eggs and beverages
  assert.deepEqual(plan.moves.map(move => [move.name, move.to, move.seller]).sort(), [
    ['Mango 1 kg', 'fresh-fruits', null], ['Wheat Flour 5kg', 'cooking-ingredients', String(seller)]]);
  assert.deepEqual(plan.unplaced.map(item => item.name), ['Shea soap']);
  assert.deepEqual(plan.hide, ['baby-care', 'fruits-vegetables', 'pantry-staples']);
  // Planning writes nothing.
  assert.equal(await Category.countDocuments(), 6);

  const record = await applyCategoryAdoption(plan, 'GreenFarm category update');
  const active = (await Category.find({ isActive: { $ne: false } }).select('slug').lean()).map(category => category.slug).sort();
  assert.deepEqual(active, [...mainCategories.map(category => category.slug), 'personal-care'].sort());
  assert.equal(await Category.countDocuments(), 15); // nothing deleted
  const moved = (await Product.findById(flour!._id).lean())!;
  // Only the category changed: the seller's review state, price and "last updated" time are untouched.
  assert.deepEqual([moved.category, moved.moderationStatus, moved.price, moved.updatedAt?.toISOString()],
    ['cooking-ingredients', 'pending', 10, updatedAt?.toISOString()]);
  assert.equal((await Product.findById(mango!._id).lean())!.category, 'fresh-fruits');
  assert.equal((await Product.findById(eggs!._id).lean())!.category, 'dairy-eggs');
  assert.equal((await Product.findById(soap!._id).lean())!.category, 'personal-care');
  const told = await VendorActivity.find({ vendorId: seller }).lean();
  assert.deepEqual(told.map(event => [event.action, String(event.targetProductId)]), [['product-updated', String(flour!._id)]]);
  // Running it again finds nothing left to do.
  const again = await planCategoryAdoption();
  assert.deepEqual([again.create, again.reactivate, again.moves, again.hide], [[], [], [], []]);

  assert.equal(await restoreCategoryAdoption(record), 2);
  assert.equal((await Product.findById(mango!._id).lean())!.category, 'fruits-vegetables');
  const restored = (await Category.find({ isActive: { $ne: false } }).select('slug').lean()).map(category => category.slug).sort();
  assert.deepEqual(restored, ['baby-care', 'dairy-eggs', 'fruits-vegetables', 'pantry-staples', 'personal-care']);
});
