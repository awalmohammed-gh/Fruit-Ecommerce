import assert from 'node:assert/strict';
import test from 'node:test';
import { filterDeals } from '../src/utils/deals.ts';

// Discounts arrive from the server already calculated; the page only filters and orders them.
const deals = [
  { _id: 'pantry', category: 'pantry', price: 100, originalPrice: 150, discount: 33 },
  { _id: 'fruit', category: 'fruit', price: 40, originalPrice: 50, discount: 20 },
];

test('category filtering and price ordering preserve the input', () => {
  assert.deepEqual(filterDeals(deals, 'fruit', '').map((item) => item._id), ['fruit']);
  assert.deepEqual(filterDeals(deals, '', 'price').map((item) => item._id), ['fruit', 'pantry']);
  assert.deepEqual(deals.map((item) => item._id), ['pantry', 'fruit']);
  assert.deepEqual(filterDeals(deals, 'missing', ''), []);
});

test('default order is biggest discount; "saving" orders by money saved', () => {
  const mixed = [
    { _id: 'high-percent', category: 'fruit', price: 5, originalPrice: 10, discount: 50 },
    { _id: 'high-saving', category: 'fruit', price: 150, originalPrice: 200, discount: 25 },
  ];
  assert.equal(filterDeals(mixed, '', '')[0]._id, 'high-percent');
  assert.equal(filterDeals(mixed, '', 'saving')[0]._id, 'high-saving');
});

import { paginateDeals } from '../src/utils/deals.ts';

test('offer pages contain eight items, preserve ordering, and include the final remainder', () => {
  const source = Array.from({length:27},(_,index) => ({_id:String(index+1)}));
  const first = paginateDeals(source,'1');
  const last = paginateDeals(source,'4');
  assert.deepEqual(first.products.map(item=>item._id),['1','2','3','4','5','6','7','8']);
  assert.deepEqual(last.products.map(item=>item._id),['25','26','27']);
  assert.deepEqual([last.start,last.end,last.page,last.totalPages],[25,27,4,4]);
  assert.equal(source.length,27);
});
test('pagination clamps stale links after filtering and safely handles empty offers', () => {
  const source = Array.from({length:3},(_,index) => ({_id:String(index)}));
  for(const value of ['99','-1','1.5','Infinity','NaN',null]) assert.equal(paginateDeals(source,value).page,1);
  const empty = paginateDeals([],'5');
  assert.deepEqual([empty.start,empty.end,empty.page,empty.totalPages],[0,0,1,1]);
  assert.deepEqual(empty.products,[]);
});
