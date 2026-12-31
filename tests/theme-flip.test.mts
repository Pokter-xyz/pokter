import assert from 'node:assert/strict';
import test from 'node:test';

import { flipped } from '../src/shell/theme';

test('one press always changes what is on screen', () => {
  for (const device of ['light', 'dark'] as const) {
    for (const theme of ['system', 'light', 'dark'] as const) {
      const before = theme === 'system' ? device : theme;
      const next = flipped(theme, device);
      assert.notEqual(next === 'system' ? device : next, before, `${theme} on a ${device} device`);
    }
  }
});

test('flipping back to the device’s own palette follows the device again', () => {
  assert.equal(flipped('system', 'light'), 'dark');
  assert.equal(flipped('dark', 'light'), 'system');
  assert.equal(flipped('system', 'dark'), 'light');
  assert.equal(flipped('light', 'dark'), 'system');
});

test('a choice the device has since caught up with still flips', () => {
  assert.equal(flipped('dark', 'dark'), 'light');
  assert.equal(flipped('light', 'light'), 'dark');
});
