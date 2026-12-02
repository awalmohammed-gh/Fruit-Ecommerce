import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryProgress } from '../src/utils/checkout.ts';

test('free delivery messaging accounts for the server requiring an order strictly above the threshold', () => {
  assert.deepEqual(deliveryProgress(75,250),{remaining:175.01,percent:30});
  assert.deepEqual(deliveryProgress(250,250),{remaining:0.01,percent:100});
  assert.deepEqual(deliveryProgress(250.01,250),{remaining:0,percent:100});
});
test('delivery progress stays within its bounds for empty and qualifying baskets', () => {
  assert.equal(deliveryProgress(0,250).percent,0);
  assert.equal(deliveryProgress(400,250).percent,100);
  assert.equal(deliveryProgress(400,250).remaining,0);
  assert.equal(deliveryProgress(0,0).percent,100);
});
