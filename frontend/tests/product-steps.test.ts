/**
 * Unit tests for the steps of the seller's product form (pages/seller/lib/productSteps.ts) and the phone's bottom bar
 * (lib/navigation.ts), run with node:test. They check that a new product's steps open in order, that a saved product
 * opens anywhere, that an address never shows a step too early, and that the bar holds only pages the member can open.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCT_STEPS, canReach, firstProblem, stepFromParam, type ProductStep } from '../src/pages/seller/lib/productSteps.ts';
import { isProductForm, sellerBarPages } from '../src/pages/seller/lib/navigation.ts';

const problems = (...steps: ProductStep[]) => new Set(steps);

test('a new product opens its steps one after the other', () => {
  const reach = (found: Set<ProductStep>) => PRODUCT_STEPS.filter((step) => canReach(step, found, false));
  assert.deepEqual(reach(problems('product', 'photo', 'prices')), ['product']);
  assert.deepEqual(reach(problems('photo', 'prices')), ['product', 'photo']);
  // A mistake made on going back closes the steps after it, whatever was filled in there.
  assert.deepEqual(reach(problems('product')), ['product']);
  assert.deepEqual(reach(problems()), [...PRODUCT_STEPS]);
  assert.equal(firstProblem(problems('prices', 'photo')), 'photo');
  assert.equal(firstProblem(problems()), 'finish');
});

test('a saved product opens at any step, also with something to correct', () => {
  assert.deepEqual(PRODUCT_STEPS.filter((step) => canReach(step, problems('product'), true)), [...PRODUCT_STEPS]);
  assert.equal(stepFromParam('prices', problems('photo'), true), 'prices');
});

test('the address never opens a step too early, and an unknown one starts at the beginning', () => {
  // Reloading the last step of a new product empties the form: it starts again at the first.
  assert.equal(stepFromParam('finish', problems('product', 'photo', 'prices'), false), 'product');
  assert.equal(stepFromParam('finish', problems('prices'), false), 'prices');
  assert.equal(stepFromParam('photo', problems('photo', 'prices'), false), 'photo');
  for (const param of [null, '', 'toString', 'PHOTO']) assert.equal(stepFromParam(param, problems(), false), 'product');
});

test('the bottom bar holds the pages this member can open, and gives way to the product form', () => {
  const bar = (seller: Parameters<typeof sellerBarPages>[0]) => sellerBarPages(seller).map((item) => item.path);
  assert.deepEqual(bar({ status: 'approved', permissions: ['catalog:read', 'catalog:write', 'orders:read'] }), ['overview', 'products', 'products/new', 'orders']);
  assert.deepEqual(bar({ status: 'approved', permissions: ['orders:read'] }), ['overview', 'orders']);
  assert.deepEqual(bar({ status: 'pending', permissions: ['catalog:read', 'catalog:write', 'orders:read'] }), ['overview']);
  assert.equal(isProductForm('/seller/farm-a/products/new', 'farm-a'), true);
  assert.equal(isProductForm('/seller/farm-a/products/665f1', 'farm-a'), true);
  assert.equal(isProductForm('/seller/farm-a/products', 'farm-a'), false);
  assert.equal(isProductForm('/seller/farm-a/products/', 'farm-a'), false);
});
