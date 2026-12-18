/**
 * Unit tests for utils/catalogFilters.ts, run with node:test (no browser needed).
 * They check that invalid URL values are rejected, that changing a filter keeps the others and resets the page,
 * that older stock links still work, and that a search keeps its vendor, location and rating filters across pages.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogQuery, changeCatalogFilter, invalidCatalogBudget } from '../src/utils/catalogFilters.ts';

test('catalog links reject invalid pages, unsupported sorts and non-finite or negative prices', () => {
  for (const page of ['-1','1.5','Infinity','NaN','0']) {
    const query=catalogQuery(new URLSearchParams({page,minPrice:'-10',maxPrice:'Infinity',sort:'unsupported'}));
    assert.equal(query.page,1); assert.equal(query.minPrice,undefined); assert.equal(query.maxPrice,undefined); assert.equal(query.sort,'newest');
  }
  assert.equal(catalogQuery(new URLSearchParams('page=3&minPrice=0&maxPrice=44.50')).maxPrice,44.5);
});
test('changing a filter returns to page one while preserving other selections and the original URL', () => {
  const current=new URLSearchParams('category=bakery&organic=true&minPrice=20&sort=price_asc&page=3');
  const next=changeCatalogFilter(current,'category','fruits-vegetables');
  assert.equal(next.has('page'),false); assert.equal(next.get('organic'),'true'); assert.equal(next.get('minPrice'),'20'); assert.equal(next.get('sort'),'price_asc'); assert.equal(current.get('page'),'3');
  assert.equal(changeCatalogFilter(next,'page','2').get('page'),'2');
});
test('availability supports both stock states and supersedes older stock-only links', () => {
  assert.equal(catalogQuery(new URLSearchParams('inStock=true')).stock,'in');
  const out=changeCatalogFilter(new URLSearchParams('inStock=true&page=2'),'stock','out');
  assert.equal(out.has('inStock'),false); assert.equal(out.has('page'),false); assert.equal(catalogQuery(out).stock,'out');
  assert.equal(catalogQuery(new URLSearchParams('stock=all&inStock=true')).stock,undefined);
});
test('budget validation accepts zero and equal endpoints and rejects a reversed range', () => {
  assert.equal(invalidCatalogBudget(new URLSearchParams('minPrice=0&maxPrice=0')),false);
  assert.equal(invalidCatalogBudget(new URLSearchParams('minPrice=45&maxPrice=45')),false);
  assert.equal(invalidCatalogBudget(new URLSearchParams('minPrice=45&maxPrice=44.99')),true);
  assert.equal(invalidCatalogBudget(new URLSearchParams('minPrice=45')),false);
});

test('a search keeps term, seller and marketplace refinements across server pages', () => {
  const params = new URLSearchParams('q=%20fresh%20&vendor=lake-farm&location=Accra&minRating=4.5&onSale=true&page=2');
  const query = catalogQuery(params);
  assert.equal(query.q, 'fresh');
  assert.equal(query.vendor, 'lake-farm');
  assert.equal(query.location, 'Accra');
  assert.equal(query.minRating, 4.5);
  assert.equal(query.onSale, true);
  assert.equal(query.page, 2);
  const next = changeCatalogFilter(params, 'vendor', 'hill-farm');
  assert.equal(catalogQuery(next).page, 1);
  assert.equal(catalogQuery(next).q, 'fresh');
  assert.equal(catalogQuery(new URLSearchParams('minRating=6')).minRating, undefined);
});
