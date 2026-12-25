/** The small rules of the Delivery Fee & Rates page (pages/admin/lib/deliveryPricing.ts): pickers, search, amounts and words. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DeliveryCharges, DeliveryRate } from '../src/frontApisRoute/deliveryRates.ts';
import { amount, areaValue, chargesWords, endsFrom, findRoutes, fromWords, pickupValue, reason, savedRoute, toWords } from '../src/pages/admin/lib/deliveryPricing.ts';

const rate = (over: Partial<DeliveryRate>): DeliveryRate => ({ _id: 'r', seller: null, fromRegion: null, toRegion: 'Greater Accra', town: '', fee: 20, active: true, updatedBy: '', updatedAt: '', history: [], ...over });
const shopToTown = rate({ _id: 'a', seller: { _id: '1', name: "Ama's Farm" }, town: 'Spintex / East Airport' });
const regionToRegion = rate({ _id: 'b', fromRegion: 'Eastern', toRegion: 'Volta', active: false });
const rates = [shopToTown, regionToRegion];
const charges: DeliveryCharges = { feeEnabled: true, method: 'zone', deliveryFee: 23, distanceBase: 10, distancePerKm: 1.5, freeDeliveryEnabled: true, freeDeliveryOver: 250 };
const money = (value: number) => `GH¢${value.toFixed(2)}`;

test('what the pickers hold becomes the two ends of a route, and finds the one already saved', () => {
  assert.deepEqual(endsFrom(pickupValue({ seller: '1' }), areaValue(shopToTown)), { seller: '1', toRegion: 'Greater Accra', town: 'Spintex / East Airport' });
  assert.deepEqual(endsFrom(pickupValue({ fromRegion: 'Bono East' }), areaValue({ toRegion: 'Volta', town: '' })), { fromRegion: 'Bono East', toRegion: 'Volta', town: '' });
  assert.equal(savedRoute(rates, 'shop:1', 'Greater Accra>Spintex / East Airport'), shopToTown);
  assert.equal(savedRoute(rates, 'region:Eastern', 'Volta>'), regionToRegion);
  assert.equal(savedRoute(rates, 'shop:1', 'Greater Accra>'), null, 'the whole region is another route');
});

test('the search looks at the shop, the town and the region, word by word', () => {
  assert.deepEqual([fromWords(regionToRegion), toWords(regionToRegion), toWords(shopToTown)], ['Every shop in Eastern', 'All of Volta', 'Spintex / East Airport']);
  const found = (search: string) => findRoutes(rates, search).map(({ _id }) => _id).join('');
  assert.deepEqual([found(''), found('ama spintex'), found('ACCRA'), found('volta'), found('ama volta')], ['ab', 'a', 'a', 'b', '']);
});

test('an amount is cedis with at most two decimals, inside its limit', () => {
  assert.deepEqual(['20', '20.55', '0', ' ', '', '20.555', '-1', '1001', 'ten'].map((text) => amount(text, 1000)), [20, 20.55, 0, null, null, null, null, null, null]);
});

test('the history and the calculator say what the charges mean', () => {
  assert.equal(chargesWords(charges, money), 'Zone-Based: by route, otherwise GH¢23.00, free over GH¢250.00');
  assert.equal(chargesWords({ ...charges, method: 'distance', freeDeliveryEnabled: false }, money), 'Distance-Based: GH¢10.00 and GH¢1.50 a kilometre, no free delivery');
  assert.equal(chargesWords({ ...charges, feeEnabled: false }, money), 'Collection off, free on every order');
  const estimate = { fee: 20, available: true, km: null, route: 'a', method: 'zone' as const };
  assert.equal(reason(estimate, charges, shopToTown, money), "Your route: Ama's Farm to Spintex / East Airport.");
  assert.match(reason({ ...estimate, route: null }, charges, undefined, money), /standard fee/);
  assert.equal(reason({ ...estimate, method: 'distance', km: 15 }, charges, undefined, money), 'About 15 km by road: GH¢10.00 + 15 × GH¢1.50.');
  assert.match(reason({ ...estimate, available: false, route: 'b' }, charges, regionToRegion, money), /Every shop in Eastern to All of Volta is marked as not delivered/);
});
