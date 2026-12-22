import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STANDING_EXPLAINED, cancellationScore, cancellationWord, followerNumber, followersText, readyText, scoreTone, scoreWord } from '../src/utils/sellerStanding.ts';

test('follower counts read naturally, short from ten thousand', () => {
  assert.deepEqual([0, 1, 2, 1240, 9999].map(followersText), ['0 followers', '1 follower', '2 followers', '1,240 followers', '9,999 followers']);
  assert.equal(followerNumber(12_400), '12.4K');
  assert.equal(followersText(1_250_000), '1.3M followers');
});

test('scores have words, and a tone that never stands alone', () => {
  assert.deepEqual([100, 90, 89, 80, 79, 65, 64, 50, 49, 0].map(scoreWord),
    ['Excellent', 'Excellent', 'Very good', 'Very good', 'Good', 'Good', 'Fair', 'Fair', 'Needs work', 'Needs work']);
  assert.deepEqual([95, 80, 79, 50, 49].map(scoreTone), ['good', 'good', 'fair', 'fair', 'poor']);
});

test('a low cancellation rate is the good one', () => {
  assert.deepEqual([0, 2, 3, 5, 10, 20, 21, 100].map(cancellationWord),
    ['Excellent', 'Excellent', 'Very good', 'Very good', 'Good', 'Fair', 'Needs work', 'Needs work']);
  assert.deepEqual([0, 8, 40].map((rate) => scoreTone(cancellationScore(rate))), ['good', 'fair', 'poor']);
});

test('packing time in plain words', () => {
  assert.deepEqual([0.4, 1, 2.6, 35, 36, 72].map(readyText),
    ['Ready within an hour', 'Ready within an hour', 'Ready in about 3 hours', 'Ready in about 35 hours', 'Ready in about 2 days', 'Ready in about 3 days']);
});

test('every figure is explained, new sellers included', () => {
  assert.deepEqual(STANDING_EXPLAINED.map(([term]) => term), ['Seller score', 'Quality', 'Customer rating', 'Shipping speed', 'Cancellation rate', 'New sellers']);
});
