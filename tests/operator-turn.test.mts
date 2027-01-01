import assert from 'node:assert/strict';
import test from 'node:test';

import { inOperatorTurn } from '../src/lib/altana/operator-turn';

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('sends from one wallet wait for each other on a chain, in the order asked', async () => {
  const seen: string[] = [];
  const send = (name: string, ms: number) => async () => { seen.push(`${name} starts`); await later(ms); seen.push(`${name} ends`); return name; };
  const all = await Promise.all([inOperatorTurn(97, send('first', 20)), inOperatorTurn(97, send('second', 1)), inOperatorTurn(97, send('third', 1))]);
  assert.deepEqual(all, ['first', 'second', 'third']);
  assert.deepEqual(seen, ['first starts', 'first ends', 'second starts', 'second ends', 'third starts', 'third ends']);
});

test('a send that fails is its own caller’s failure, and the next still goes', async () => {
  const failing = inOperatorTurn(97, async () => { throw new Error('reverted'); });
  const next = inOperatorTurn(97, async () => 'sent');
  await assert.rejects(failing, /reverted/);
  assert.equal(await next, 'sent');
});

test('the two networks do not wait for each other', async () => {
  let release = () => {};
  const held = inOperatorTurn(97, () => new Promise<void>((resolve) => { release = resolve; }));
  assert.equal(await inOperatorTurn(56, async () => 'sent'), 'sent');
  release();
  await held;
});
