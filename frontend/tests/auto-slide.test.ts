/** The home page's self-moving row (utils/autoSlide.ts): one item at a time, turning round at the ends. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { nextStop } from '../src/utils/autoSlide.ts';

const stops = [0, 100, 200, 300, 400, 500];

test('it moves one item on, turns round at each end, and never leaves the row', () => {
  const visited: number[] = [];
  let at = { left: 0, direction: 1 as 1 | -1 };
  for (let i = 0; i < 8; i++) { at = nextStop(stops, at.left, 250, at.direction); visited.push(at.left); }
  assert.deepEqual(visited, [100, 200, 250, 200, 100, 0, 100, 200]);
});

test('it goes on from wherever the shopper left the row', () => {
  assert.deepEqual(nextStop(stops, 137, 250, 1), { left: 200, direction: 1 });
  assert.deepEqual(nextStop(stops, 137, 250, -1), { left: 100, direction: -1 });
  // Swiped to an end: it heads back the other way, whatever it was doing.
  assert.deepEqual(nextStop(stops, 250, 250, 1), { left: 200, direction: -1 });
  assert.deepEqual(nextStop(stops, 0, 250, -1), { left: 100, direction: 1 });
  // A pixel off an item counts as there.
  assert.equal(nextStop(stops, 99.4, 250, 1).left, 200);
});

test('an empty or fitting row stays where it is', () => {
  assert.equal(nextStop([], 0, 0, 1).left, 0);
  assert.equal(nextStop(stops, 0, 0, 1).left, 0);
});
