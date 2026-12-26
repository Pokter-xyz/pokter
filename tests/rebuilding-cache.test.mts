import assert from 'node:assert/strict';
import test from 'node:test';

import { rebuildingCache } from '../src/lib/cache/stale-while-rebuilding';
import { mapYielding } from '../src/lib/concurrency';

/*
 * The catalogue's cache: who waits for a build and who is served the last
 * one. Builds here are counted and finished by hand, and the clock is the
 * test's, so each read's answer is exact.
 */

function harness({ freshMs = 100, maxStaleMs = 1_000, retryMs = 50 } = {}) {
  let clock = 0;
  let version = 0;
  const started: Array<{ args: string; finish: (value: string) => void; fail: () => void }> = [];
  const cache = rebuildingCache<string, string>({
    build: (args) => new Promise((resolve, reject) => {
      started.push({ args, finish: resolve, fail: () => reject(new Error('registry down')) });
    }),
    freshMs, maxStaleMs, retryMs,
    version: () => version,
    now: () => clock,
  });
  /* Lets queued rebuilds reach their `build` call. */
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  return { cache, started, turn, at: (ms: number) => { clock = ms; }, bump: () => { version += 1; } };
}

test('the first read waits for a build, and reads while it is fresh share it', async () => {
  const h = harness();
  const first = h.cache.get('k', 'a');
  const second = h.cache.get('k', 'a');
  h.started[0].finish('one');
  assert.deepEqual(await Promise.all([first, second]), ['one', 'one']);
  h.at(99);
  assert.equal(await h.cache.get('k', 'a'), 'one');
  assert.equal(h.started.length, 1);
});

test('a read past freshness is answered at once from the last build, and the one after the rebuild sees the new one', async () => {
  const h = harness();
  const first = h.cache.get('k', 'a');
  h.started[0].finish('one');
  await first;
  h.at(150);
  assert.equal(await h.cache.get('k', 'a'), 'one', 'not kept waiting');
  assert.equal(await h.cache.get('k', 'a'), 'one');
  await h.turn();
  assert.equal(h.started.length, 2, 'one rebuild for both reads');
  h.started[1].finish('two');
  await h.cache.settled();
  assert.equal(await h.cache.get('k', 'a'), 'two');
});

test('a change to what it is built from starts a rebuild on the next read, however fresh the build', async () => {
  const h = harness();
  const first = h.cache.get('k', 'a');
  h.started[0].finish('one');
  await first;
  h.bump();
  assert.equal(await h.cache.get('k', 'a'), 'one');
  await h.turn();
  assert.equal(h.started.length, 2);
  /* A second change while that rebuild runs is not lost: its result is already behind. */
  h.bump();
  h.started[1].finish('two');
  await h.cache.settled();
  assert.equal(await h.cache.get('k', 'a'), 'two');
  await h.turn();
  assert.equal(h.started.length, 3);
});

test('rebuilds for different keys run one after another', async () => {
  const h = harness();
  const reads = [h.cache.get('a', 'a'), h.cache.get('b', 'b')];
  h.started[0].finish('a1');
  h.started[1].finish('b1');
  await Promise.all(reads);
  h.at(150);
  void h.cache.get('a', 'a');
  void h.cache.get('b', 'b');
  await h.turn();
  assert.deepEqual(h.started.slice(2).map((s) => s.args), ['a'], 'the second waits for the first');
  h.started[2].finish('a2');
  await h.turn();
  assert.deepEqual(h.started.slice(2).map((s) => s.args), ['a', 'b']);
  h.started[3].finish('b2');
  await h.cache.settled();
});

test('a rebuild that fails keeps the last build and is not retried at once', async () => {
  const h = harness();
  const first = h.cache.get('k', 'a');
  h.started[0].finish('one');
  await first;
  h.at(150);
  void h.cache.get('k', 'a');
  await h.turn();
  h.started[1].fail();
  await h.cache.settled();
  assert.equal(await h.cache.get('k', 'a'), 'one');
  await h.turn();
  assert.equal(h.started.length, 2, 'inside the retry wait');
  h.at(201);
  assert.equal(await h.cache.get('k', 'a'), 'one');
  await h.turn();
  assert.equal(h.started.length, 3);
  h.started[2].finish('two');
  await h.cache.settled();
});

test('a build too old to show is not shown: the read waits for a new one', async () => {
  const h = harness();
  const first = h.cache.get('k', 'a');
  h.started[0].finish('one');
  await first;
  h.at(1_001);
  const late = h.cache.get('k', 'a');
  h.started[1].finish('two');
  assert.equal(await late, 'two');
});

test('a first build that fails is not kept', async () => {
  const h = harness();
  const first = h.cache.get('k', 'a');
  h.started[0].fail();
  await assert.rejects(first);
  const again = h.cache.get('k', 'a');
  h.started[1].finish('one');
  assert.equal(await again, 'one');
});

test('a long loop gives way between slices and returns what map would', async () => {
  let clock = 0;
  let otherWorkRan = false;
  const seenByLast: boolean[] = [];
  setImmediate(() => { otherWorkRan = true; });
  const doubled = await mapYielding([1, 2, 3, 4, 5, 6], (n) => { clock += 5; seenByLast.push(otherWorkRan); return n * 2; }, { sliceMs: 10, now: () => clock });
  assert.deepEqual(doubled, [2, 4, 6, 8, 10, 12]);
  assert.deepEqual(seenByLast, [false, false, true, true, true, true], 'what was waiting ran after the first slice, not after the loop');
  assert.deepEqual(await mapYielding([], (n: number) => n), []);
});
