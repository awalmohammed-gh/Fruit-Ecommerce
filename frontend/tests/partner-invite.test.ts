import assert from 'node:assert/strict';
import test from 'node:test';
import { inviteDue, nextInvite, parseInvite, REMIND_MAX_MS, REMIND_MIN_MS, SHOW_AFTER_MS, startOfNextDay } from '../src/utils/partnerInvite.ts';

const minute = 60 * 1000;
const now = new Date(2026, 11, 5, 14, 30, 0).getTime(); // 5 December, 14:30 on this machine's clock

test('partner invitation: appears only after 3 minutes in the app', () => {
  assert.equal(SHOW_AFTER_MS, 3 * minute);
  assert.equal(inviteDue(null, now, 3 * minute - 1), false);
  assert.equal(inviteDue(null, now, 3 * minute), true);
});

test('partner invitation: "Remind me later" brings it back 8 to 10 minutes later', () => {
  assert.equal(nextInvite('later', now, 0), now + 8 * minute);
  assert.equal(nextInvite('later', now, 1), now + 10 * minute);
  for (let i = 0; i < 50; i++) {
    const at = nextInvite('later', now, Math.random());
    assert.ok(at >= now + REMIND_MIN_MS && at <= now + REMIND_MAX_MS);
  }
  const stored = String(nextInvite('later', now, 0.5));
  assert.equal(inviteDue(stored, now + 8 * minute, 20 * minute), false);
  assert.equal(inviteDue(stored, now + 9 * minute, 20 * minute), true);
});

test('partner invitation: "Not now" and "Apply" wait until the next day', () => {
  const midnight = new Date(2026, 11, 6, 0, 0, 0).getTime();
  assert.equal(startOfNextDay(now), midnight);
  assert.equal(startOfNextDay(new Date(2026, 11, 31, 23, 59).getTime()), new Date(2027, 0, 1).getTime());
  for (const answer of ['not-now', 'apply'] as const) {
    const stored = String(nextInvite(answer, now, 0.5));
    assert.equal(inviteDue(stored, midnight - 1, 60 * minute), false, answer);
    // The next day it waits for 3 minutes in the app again.
    assert.equal(inviteDue(stored, midnight + minute, 2 * minute), false, answer);
    assert.equal(inviteDue(stored, midnight + minute, 3 * minute), true, answer);
  }
});

test('partner invitation: stops for good after applying, and ignores unreadable values', () => {
  assert.equal(inviteDue('never', now, 999 * minute), false);
  assert.equal(parseInvite('never'), 'never');
  for (const junk of ['', 'abc', '-5', 'NaN', null]) assert.equal(parseInvite(junk), 0);
});
