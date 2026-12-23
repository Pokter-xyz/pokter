import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isWinter, WINTER } from '../src/lib/season';

test('the winter dressing goes up on 1 December and comes down after New Year’s Day', () => {
  assert.equal(isWinter(Date.parse('2026-11-30T23:59:59Z')), false);
  assert.equal(isWinter(Date.parse('2026-12-01T00:00:00Z')), true);
  assert.equal(isWinter(Date.parse('2027-01-01T23:59:59Z')), true);
  assert.equal(isWinter(Date.parse('2027-01-02T00:00:00Z')), false);
  assert.ok(WINTER.from < WINTER.until);
});
