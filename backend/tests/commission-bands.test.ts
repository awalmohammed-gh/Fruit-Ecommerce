/**
 * Price ranges for GreenFarm's percentage (models/commissionBands.ts, services/commission.ts). No database.
 * Covers: which lists of ranges are refused; prices on, between and beyond the edges; size, product, category and normal
 * asked in turn; 0% and gaps; what counts as an increase; and percentages saved before ranges existed.
 * How an order is charged with them is tested in finance.test.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import CommissionRate from '../models/CommissionRate.js';
import { bandFor, bandProblem, bandText, MAX_BANDS, type CommissionBand } from '../models/commissionBands.js';
import { commissionOf, raises, rateFor, sheetAt, type RateRow } from '../services/commission.js';

/** Cedis, for reading: band(50, 150, 4) is GH₵50 to below GH₵150 at 4%. */
const band = (from: number, below: number | null, rate: number): CommissionBand => ({ from: from * 100, below: below === null ? null : below * 100, rate });
const example = [band(0.01, 50, 2), band(50, 150, 4), band(150, 500, 6), band(500, null, 8)];
const now = new Date('2027-03-10T15:00:00Z');
type Size = { variant: string; rate?: number; bands?: CommissionBand[] };
const row = (scope: 'normal' | 'category' | 'product', rate: number | null, bands: CommissionBand[] = [], sizes: Size[] = [], extra: object = {}) =>
  ({ _id: scope, scope, category: 'rice', product: 'p1', rate, bands, sizes, ...extra }) as unknown as RateRow;
const at = (rows: RateRow[], price: number, size = '1kg', product = 'p1') => rateFor(sheetAt(rows, now), { _id: product, category: 'rice' }, size, Math.round(price * 100));

test('a list of ranges is refused when it is unclear', () => {
  assert.equal(bandProblem(example), null);
  assert.equal(bandProblem([]), null);
  assert.equal(bandProblem([band(0, 50, 2), band(100, 200, 3)]), null, 'a gap is allowed');
  assert.equal(bandProblem([band(0, null, 0)]), null, '0% is a real percentage');
  for (const [bands, message] of [
    [[band(-1, 50, 2)], /from GH₵0\.00/], [[{ from: 10.5, below: 20, rate: 2 }], /two decimals/], [[band(50, 50, 2)], /higher than its start/], [[band(50, 20, 2)], /higher than its start/],
    [[band(0, 50, -1)], /from 0 to 50%/], [[band(0, 50, 50.01)], /from 0 to 50%/], [[band(0, 50, 2.345)], /two decimals/],
    [[band(50, 150, 4), band(100, 200, 6)], /overlap: GH₵50\.00 to below GH₵150\.00, and GH₵100\.00 to below GH₵200\.00/], [[band(50, 150, 4), band(50, 150, 6)], /overlap/],
    [[band(50, null, 4), band(100, null, 6)], /overlap: GH₵50\.00 and above/], [[band(50, 150, 4), band(0, 50, 2)], /lowest first/],
    [Array.from({ length: MAX_BANDS + 1 }, (_, index) => band(index, index + 1, 1)), /at most 10/],
  ] as const) assert.match(bandProblem(bands) ?? 'nothing', message);
  assert.equal(bandText(example[1]!), 'GH₵50.00 to below GH₵150.00');
});

test('a price on an edge belongs to the range that starts there', () => {
  const rate = (price: number) => bandFor(example, Math.round(price * 100))?.rate;
  assert.deepEqual([0, 0.01, 25, 49.99, 50, 149.99, 150, 499.99, 500, 100_000].map(rate), [undefined, 2, 2, 2, 4, 4, 6, 6, 8, 8]);
});

test('each place is asked in turn: its range first, then its one percentage', () => {
  const normal = row('normal', 10, example), category = row('category', null, [band(0, 100, 2), band(100, 500, 4)]), product = row('product', 5);
  const sizes = row('product', null, [], [{ variant: '25kg', bands: [band(0, 600, 3), band(600, null, 5)] }, { variant: 'crate', rate: 0 }]);
  assert.deepEqual(at([normal], 100), { rate: 4, from: 'normal', band: example[1] });
  assert.deepEqual(at([normal], 0), { rate: 10, from: 'normal' }, 'outside every range: the one percentage');
  assert.equal(at([normal, category], 100).from, 'category');
  assert.deepEqual(at([normal, category], 500), { rate: 8, from: 'normal', band: example[3] }, 'no range and no percentage there: the next place');
  assert.deepEqual(at([normal, category, product], 100), { rate: 5, from: 'product' }, "a product's one percentage counts before its category's ranges");
  assert.deepEqual([550, 600].map((price) => at([normal, category, sizes], price, '25kg').rate), [3, 5]);
  assert.deepEqual(at([normal, category, sizes], 100, 'crate'), { rate: 0, from: 'size' }, '0% stops there');
  assert.equal(at([normal, category, sizes], 100, '1kg').from, 'category', "one size's ranges never reach another size");
  assert.equal(at([normal, category, sizes], 100, '25kg', 'p2').from, 'category', "nor another seller's product");
  assert.deepEqual(at([row('normal', null, [band(50, null, 4)])], 10), { rate: 0, from: 'none' });
});

test('the sums from the examples', () => {
  assert.deepEqual([commissionOf(300, 4), commissionOf(120, 5), commissionOf(600, 5), commissionOf(550, 5)], [12, 6, 30, 27.5]);
});

test('more at any price is an increase, and waits for the notice', () => {
  const more = (rows: RateRow[], target: RateRow, change: { rate: number | null; bands?: CommissionBand[]; sizes?: Size[] }) =>
    raises(rows, target, { rate: change.rate, ...(change.bands && { bands: change.bands }), sizes: (change.sizes ?? []) as never }, { _id: 'p1', category: 'rice' }, ['1kg', '25kg'], now);
  const normal = row('normal', 5), banded = row('normal', 5, [band(50, 150, 4)]);
  assert.equal(more([normal], normal, { rate: 5, bands: [band(50, 150, 4)] }), false, 'less in one range');
  assert.equal(more([normal], normal, { rate: 5, bands: [band(50, 150, 4), band(500, null, 5.5)] }), true, 'less in one range, more in another');
  assert.equal(more([banded], banded, { rate: 5 }), true, 'taking a cheaper range away');
  assert.equal(more([banded], banded, { rate: 5, bands: [band(50, 100, 4)] }), true, 'making a cheaper range smaller');
  assert.equal(more([banded], banded, { rate: 5, bands: [band(50, 200, 4)] }), false, 'making it bigger');
  assert.equal(more([banded], banded, { rate: 4, bands: [] }), false);
  const category = row('category', null, [band(0, 100, 5)]);
  assert.equal(more([banded, category], category, { rate: null }), false, 'without its range the normal 4% or 5% counts');
  assert.equal(more([banded], row('product', null), { rate: null, sizes: [{ variant: '25kg', bands: [band(100, 120, 4.5)] }] }), true, 'one size, one range');
  const rising = row('normal', 5, [], [], { next: { rate: 5, bands: [band(500, null, 9)], sizes: [], from: new Date('2027-03-13T00:00:00Z') } });
  assert.equal(at([rising], 600).rate, 5, 'a planned range waits for its day');
  assert.equal(rateFor(sheetAt([rising], new Date('2027-03-13T00:00:00Z')), { _id: 'p1', category: 'rice' }, '1kg', 60_000).rate, 9);
  assert.equal(more([rising, row('category', 6)], row('category', 6), { rate: null }), true, 'less today, more once the planned range starts');
});

test('what the database accepts, and percentages from before ranges', async () => {
  const problem = (values: object) => new CommissionRate({ _id: 'normal', scope: 'normal', updatedBy: 'owner@greenfarm.test', ...values }).validate().then(() => null, (error: Error) => error.message);
  assert.equal(await problem({ rate: 5, bands: example }), null);
  assert.equal(await problem({ sizes: [{ variant: 'a'.repeat(24), bands: example }, { variant: 'b'.repeat(24), rate: 0 }] }), null);
  assert.match(await problem({ sizes: [{ variant: 'a'.repeat(24) }] }) ?? '', /rate/, 'a size with neither a percentage nor ranges');
  assert.match(await problem({ bands: [band(50, 150, 4), band(100, 200, 6)] }) ?? '', /overlap/);
  assert.match(await problem({ next: { from: now, bands: [band(50, 20, 4)] } }) ?? '', /higher than its start/, 'planned ranges are checked too');
  const old = new CommissionRate({ _id: 'normal', scope: 'normal', rate: 8, updatedBy: 'owner@greenfarm.test' }).toObject();
  assert.equal('bands' in old, false);
  assert.deepEqual(at([old as unknown as RateRow], 75), { rate: 8, from: 'normal' });
});

test('every price gets exactly one percentage, and the website works out the same one as the server', async () => {
  // The website's own copy of the rule, so a seller is never shown another amount than the one an order carries.
  const website = async (name: string) => import(new URL(`../../frontend/src/utils/${name}.ts`, import.meta.url).href);
  const [{ rateAt }, { placesOf }, { split }] = await Promise.all([website('commissionRanges'), website('sellerCommission'), website('commission')]);
  // The same made-up rules every time, so a failure can be repeated.
  let seed = 20261223;
  const random = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below; };
  const place = () => {
    const bands: CommissionBand[] = [];
    for (let from = random(3) * 700; bands.length < random(5); from += random(2) * 500) {
      const below = from + 1 + random(3000);
      bands.push({ from, below: random(4) ? below : null, rate: random(5001) / 100 });
      if (bands.at(-1)!.below === null) break;
      from = below;
    }
    assert.equal(bandProblem(bands), null);
    return { rate: random(3) ? random(5001) / 100 : null, bands };
  };
  for (let round = 0; round < 400; round += 1) {
    const size = random(2) ? { variant: '1kg', ...place() } : null, [product, category, normal] = [place(), place(), place()];
    const rows = [row('product', product.rate, product.bands, size ? [size as Size] : []), row('category', category.rate, category.bands), row('normal', normal.rate, normal.bands)];
    const sheet = sheetAt(rows, now), seen = placesOf({ normal, categories: { rice: category }, product: { ...product, sizes: size ? { '1kg': size } : {} } }, 'rice', '1kg');
    const edges = [size, product, category, normal].flatMap((entry) => entry?.bands.flatMap(({ from, below }) => [from, below ?? from]) ?? []);
    for (const price of new Set([0, 1, random(20_000), ...edges.flatMap((edge) => [Math.max(0, edge - 1), edge, edge + 1])])) {
      const found = rateFor(sheet, { _id: 'p1', category: 'rice' }, '1kg', price), shown = rateAt(seen, price);
      assert.deepEqual([shown.rate, shown.from], [found.rate, found.from], `round ${round}, ${price} pesewas`);
      const holding = [size, product, category, normal].flatMap((entry) => entry?.bands.filter((entry) => entry.from <= price && (entry.below == null || price < entry.below)).slice(1) ?? []);
      assert.equal(holding.length, 0, 'no place has two ranges for one price');
      const kept = commissionOf(price / 100, found.rate), parts = split(price / 100, found.rate);
      assert.ok(kept >= 0 && kept <= price / 100);
      assert.equal(Math.round(parts.receive * 100), price - Math.round(kept * 100), 'the seller is shown what the order leaves them');
    }
  }
});
