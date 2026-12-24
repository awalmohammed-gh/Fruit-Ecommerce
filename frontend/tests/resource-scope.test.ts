/**
 * Phase 15 frontend data isolation: the rule useResource uses to decide which data a screen may show
 * (src/utils/resourceScope.ts), and clearing toasts on a change of account (src/components/toast/toast.ts).
 * Run: node --experimental-strip-types --test tests/*.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scopedData, UNSCOPED } from '../src/utils/resourceScope.ts';
import toast, { dismissAll, getToasts } from '../src/components/toast/toast.ts';

const root = join(import.meta.dirname, '..');
const sellerA = { vendors: [{ slug: 'kofi-farms' }] };

test('unscoped resources keep their previous data while the next page or filter loads', () => {
  assert.equal(scopedData(sellerA, UNSCOPED, UNSCOPED), sellerA);
  assert.equal(scopedData(null, UNSCOPED, UNSCOPED), null);
});

test('scoped data shows only for the owner it was loaded for', () => {
  assert.equal(scopedData(sellerA, 'user-a', 'user-a'), sellerA, 'same account: shown, also while it reloads');
  assert.equal(scopedData(sellerA, 'user-a', 'user-b'), null, 'another account: never shown');
  assert.equal(scopedData(sellerA, 'vendor-a', 'vendor-b'), null, 'another seller record: never shown');
  assert.equal(scopedData(sellerA, UNSCOPED, 'user-a'), null, 'data loaded without a scope never counts as an owner\'s');
});

test('a null scope (signed out, or no record chosen) hides loaded data', () => {
  assert.equal(scopedData(sellerA, 'user-a', null), null);
  assert.equal(scopedData(sellerA, null, null), null, 'nothing loaded for nobody is ever shown');
});

test('dismissAll clears every toast, including ones still on their timers', () => {
  toast.success('Order cancelled');
  toast.error('Unable to save');
  assert.equal(getToasts().length, 2);
  dismissAll();
  assert.deepEqual(getToasts(), []);
  dismissAll(); // nothing left: a no-op
  assert.deepEqual(getToasts(), []);
});

test("every request made for the signed-in account says whose data it is", () => {
  // Without it, the previous account's data stays on screen while the next account's loads, or if that fails.
  const pages = globSync('src/**/*.{ts,tsx}', { cwd: root });
  assert.ok(pages.length > 100);
  const missing = pages.flatMap((page) => {
    const calls = readFileSync(join(root, page), 'utf8').match(/useResource(<[^(]*>)?\(\s*(user \? )?`[^`]*\$\{(user\._id|userId)\}[\s\S]*?\);/g) ?? [];
    return calls.filter((call) => !/(user\?\._id \?\? null|userId|: null)[,\s]*\);$/.test(call)).map((call) => `${page}: ${call.split('\n')[0]}`);
  });
  assert.deepEqual(missing, []);
});
