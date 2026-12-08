import assert from 'node:assert/strict';
import test from 'node:test';

import { createBreaker } from '../src/lib/scan/breaker';

/*
 * The breaker that stops a catalogue render paying for hundreds of failures
 * one at a time. Driven by an injected clock, so none of this sleeps.
 */

function clock(start = 1_000) {
  let at = start;
  return { now: () => at, pass: (ms: number) => (at += ms) };
}

test('a healthy registry is never blocked, however many calls succeed', () => {
  const b = createBreaker({ failuresBeforeOpen: 3 });
  for (let i = 0; i < 50; i += 1) {
    assert.equal(b.blocked(), false);
    b.succeeded();
  }
  assert.equal(b.state(), 'closed');
});

test('the first failures are paid for, and then the rest are refused', () => {
  const b = createBreaker({ failuresBeforeOpen: 3, now: clock().now });
  for (let i = 0; i < 2; i += 1) {
    assert.equal(b.blocked(), false, 'under the threshold the call still goes out');
    b.failed();
  }
  assert.equal(b.blocked(), false, 'the third call is the one that trips it');
  b.failed();
  assert.equal(b.blocked(), true);
  assert.equal(b.state(), 'open');
  /* This is the whole point: the next hundred calls cost nothing. */
  for (let i = 0; i < 100; i += 1) assert.equal(b.blocked(), true);
});

test('failures have to be consecutive, so an intermittent registry stays open for business', () => {
  const b = createBreaker({ failuresBeforeOpen: 3, now: clock().now });
  b.failed();
  b.failed();
  b.succeeded();
  b.failed();
  b.failed();
  assert.equal(b.blocked(), false, 'two more after a success is not three in a row');
});

test('after the cool-off one call is let through, and one failure re-opens it', () => {
  const c = clock();
  const b = createBreaker({ failuresBeforeOpen: 3, coolOffMs: 30_000, now: c.now });
  for (let i = 0; i < 3; i += 1) b.failed();
  assert.equal(b.blocked(), true);

  c.pass(29_999);
  assert.equal(b.blocked(), true, 'still inside the cool-off');

  c.pass(2);
  assert.equal(b.blocked(), false, 'one trial call goes out');
  /* The point of the probe: a parallel wave behind it is still refused. */
  for (let i = 0; i < 50; i += 1) assert.equal(b.blocked(), true, 'everything else waits on what the probe finds');
  b.failed();
  assert.equal(b.blocked(), true, 'and a single failure re-opens, rather than spending another round');
});

test('only one probe goes out per cool-off, however many callers arrive at once', () => {
  const c = clock();
  const b = createBreaker({ failuresBeforeOpen: 2, coolOffMs: 10_000, now: c.now });
  b.failed();
  b.failed();

  let escaped = 0;
  c.pass(10_001);
  /* A hundred renders hitting the lapse together: this is the case that cost 28 seconds. */
  for (let i = 0; i < 100; i += 1) if (!b.blocked()) escaped += 1;
  assert.equal(escaped, 1);
});

test('a trial call that succeeds closes it, and the count starts again', () => {
  const c = clock();
  const b = createBreaker({ failuresBeforeOpen: 3, coolOffMs: 30_000, now: c.now });
  for (let i = 0; i < 3; i += 1) b.failed();
  c.pass(30_001);

  assert.equal(b.blocked(), false);
  b.succeeded();
  assert.equal(b.state(), 'closed');

  b.failed();
  b.failed();
  assert.equal(b.blocked(), false, 'two failures after recovery is not enough to trip it again');
});

test('the clock only moves when asked, so the cool-off cannot expire early', () => {
  const c = clock();
  const b = createBreaker({ failuresBeforeOpen: 1, coolOffMs: 10_000, now: c.now });
  b.failed();
  assert.equal(b.blocked(), true);
  c.pass(9_999);
  assert.equal(b.blocked(), true);
});
