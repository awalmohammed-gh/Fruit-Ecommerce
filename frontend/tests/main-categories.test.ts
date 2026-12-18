// GreenFarm's main categories on the storefront: order, photos and where retired category addresses lead.
import assert from 'node:assert/strict';
import test from 'node:test';
import { categoryPhoto, homeCategories, inHomeOrder, mainCategorySlugs, retiredCategory, storefrontCategories } from '../src/utils/categoryPhotos.ts';

test('the storefront lists the eleven main categories in order', () => {
  assert.deepEqual(homeCategories.map(category => category.name), [
    'Vegetables & Herbs', 'Fresh Fruits', 'Tubers, Roots & Plantain', 'Grains, Cereals & Legumes', 'Meat & Poultry',
    'Fish & Seafood', 'Dairy & Eggs', 'Cooking Ingredients', 'Packaged Foods & Provisions', 'Beverages', 'Bakery & Snacks',
  ]);
  const sorted = inHomeOrder([{ slug: 'beverages' }, { slug: 'other' }, { slug: 'vegetables-herbs' }, { slug: 'dairy-eggs' }]);
  assert.deepEqual(sorted.map(category => category.slug), ['vegetables-herbs', 'dairy-eggs', 'beverages', 'other']);
  assert.equal(mainCategorySlugs.length, 11);
});

test('a category\'s own photo wins over the default one', () => {
  assert.equal(categoryPhoto({ slug: 'dairy-eggs' }), '/content/category-dairy-eggs.jpg');
  assert.equal(categoryPhoto({ slug: 'dairy-eggs', image: 'https://example.com/own.webp' }), 'https://example.com/own.webp');
  assert.equal(categoryPhoto({ slug: 'fish-seafood' }), '');
});

test('retired category addresses lead to their main category, or the whole catalogue', () => {
  assert.equal(retiredCategory('fruits-vegetables'), 'vegetables-herbs');
  assert.equal(retiredCategory('pantry-staples'), 'packaged-foods-provisions');
  assert.equal(retiredCategory('bakery'), 'bakery-snacks');
  assert.equal(retiredCategory('personal-care'), '');
  assert.equal(retiredCategory('vegetables-herbs'), undefined);
  assert.equal(retiredCategory('constructor'), undefined);
});

test('shoppers always browse the main categories, never retired ones', () => {
  // Before the store moves to the main categories it still lists the older ones: none of them show.
  const before = storefrontCategories([
    { slug: 'fruits-vegetables', name: 'Fruits & Vegetables', image: '', cover: '/a.webp', productCount: 10 },
    { slug: 'dairy-eggs', name: 'Dairy & Eggs', image: '', cover: '/eggs.webp', productCount: 4 },
    { slug: 'spices', name: 'Spices', image: '/own.webp', productCount: 2 },
  ]);
  assert.deepEqual(before.map(category => category.slug), [...mainCategorySlugs, 'spices']);
  const dairy = before.find(category => category.slug === 'dairy-eggs')!;
  assert.deepEqual([dairy.productCount, dairy.photo], [4, '/content/category-dairy-eggs.jpg']);
  // A category with no photo of its own or by default uses its newest product's photo.
  const fruits = storefrontCategories([{ slug: 'fresh-fruits', name: 'Fresh Fruits', image: '', cover: '/mango.webp', productCount: 5 }])[1]!;
  assert.deepEqual([fruits.slug, fruits.photo, fruits.productCount], ['fresh-fruits', '/mango.webp', 5]);
  assert.equal(storefrontCategories(undefined).length, 11);
});
