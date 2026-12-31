import assert from 'node:assert/strict';
import test from 'node:test';

import { lastAnswer } from '../src/lib/net/last-answer';

const settled = () => new Promise((resolve) => setImmediate(resolve));
const MINUTE = 60_000;

test('it answers at once from what it knows, however long the service takes', async () => {
  let release = () => {};
  const answers = lastAnswer({ label: 'test', ask: () => new Promise<void>((resolve) => { release = resolve; }) });
  assert.equal(answers(), true, 'never asked: nothing is withdrawn');
  await settled();
  assert.equal(answers(), true, 'still waiting');
  release();
  await settled();
  assert.equal(answers(), true);
});

test('a failure is told to the next caller, and a recovery to the one after it is asked again', async () => {
  let clock = 0;
  let up = false;
  let asked = 0;
  const answers = lastAnswer({ label: 'test', now: () => clock, ask: async () => { asked += 1; if (!up) throw new Error('bad reply'); } });
  answers();
  await settled();
  assert.equal(answers(), false);
  up = true;
  clock += MINUTE - 1;
  assert.equal(answers(), false);
  await settled();
  assert.equal(asked, 1, 'a failing service is asked at most once a minute');
  clock += 1;
  assert.equal(answers(), false, 'the caller who asks again does not wait');
  await settled();
  assert.equal(answers(), true);
  assert.equal(asked, 2);
});

test('many callers share one question, and one that throws at once is a failure', async () => {
  let asked = 0;
  const answers = lastAnswer({ label: 'test', ask: () => { asked += 1; throw new Error('not set up'); } });
  for (let i = 0; i < 20; i += 1) answers();
  await settled();
  assert.equal(asked, 1);
  assert.equal(answers(), false);
});
