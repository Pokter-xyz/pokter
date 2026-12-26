import assert from 'node:assert/strict';
import test from 'node:test';

import { sampleCpu, summarizeCpuProfile } from '../src/lib/health/cpu-profile';

/* What a CPU sample is reduced to before it is stored with a saturation episode. */

const frame = (id: number, functionName: string, url = '', lineNumber = 0) => ({ id, callFrame: { functionName, url, lineNumber } });

test('the frames with the most time of their own come first, idle is left out, and paths are shortened', () => {
  const summary = summarizeCpuProfile({
    nodes: [
      frame(1, '(idle)'),
      frame(2, 'historyFor', 'file:///app/.next/server/chunks/store.js?v=1', 582),
      frame(3, '(garbage collector)'),
      frame(4, '', 'file:///app/.next/server/app/page.js', 9),
    ],
    samples: [1, 2, 2, 3, 4, 2, 1],
    timeDeltas: [4_000, 3_000, 2_000, 1_000, 500, 1_000, 6_000],
  });
  assert.equal(summary.sampledMs, 18);
  assert.equal(summary.busyMs, 8);
  assert.deepEqual(summary.frames, [
    { name: 'historyFor', where: 'chunks/store.js:583', selfMs: 6 },
    { name: '(garbage collector)', where: '', selfMs: 1 },
    { name: '(anonymous)', where: 'app/page.js:10', selfMs: 1 },
  ]);
});

test('only the hottest few are kept, and a profile with no samples is empty', () => {
  const nodes = Array.from({ length: 30 }, (_, i) => frame(i + 1, `f${i}`, 'file:///app/x.js', i));
  const summary = summarizeCpuProfile({ nodes, samples: nodes.map((n) => n.id), timeDeltas: nodes.map((_, i) => (i + 1) * 1_000) }, 3);
  assert.deepEqual(summary.frames.map((f) => f.name), ['f29', 'f28', 'f27']);
  assert.deepEqual(summarizeCpuProfile({ nodes: [] }), { sampledMs: 0, busyMs: 0, frames: [] });
});

test('a sample of this process names the function that was busy', async () => {
  function spinForTheSample(until: number) {
    let n = 0;
    while (Date.now() < until) n += Math.sqrt(n + 1);
    return n;
  }
  const sampling = sampleCpu(60, { intervalUs: 500 });
  setTimeout(() => spinForTheSample(Date.now() + 120), 5);
  const summary = await sampling;
  assert.ok(summary.busyMs > 50, `busy ${summary.busyMs}ms`);
  assert.equal(summary.frames[0].name, 'spinForTheSample');
});
