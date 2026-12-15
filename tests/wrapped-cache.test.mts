import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keep } from '../src/lib/wrapped/cache';

test('a kept value is made once within its window and again after it', async () => {
  let clock = 0;
  let made = 0;
  const remember = keep<number>(10, { now: () => clock });
  const make = async () => ++made;

  assert.equal(await remember('a', 100, make), 1);
  assert.equal(await remember('a', 100, make), 1);
  clock = 101;
  assert.equal(await remember('a', 100, make), 2);
});

test('callers at the same moment share one making', async () => {
  let made = 0;
  const remember = keep<number>(10);
  const make = () => new Promise<number>((resolve) => setTimeout(() => resolve(++made), 5));

  const [first, second] = await Promise.all([remember('a', 1000, make), remember('a', 1000, make)]);
  assert.equal(first, 1);
  assert.equal(second, 1);
});

test('a failure is not kept', async () => {
  let attempt = 0;
  const remember = keep<number>(10);
  const make = async () => {
    attempt += 1;
    if (attempt === 1) throw new Error('first try fails');
    return attempt;
  };

  await assert.rejects(remember('a', 1000, make));
  assert.equal(await remember('a', 1000, make), 2);
});

test('the oldest entry leaves when the keep is full', async () => {
  let made = 0;
  const remember = keep<number>(2);
  const make = async () => ++made;

  await remember('a', 1000, make);
  await remember('b', 1000, make);
  await remember('c', 1000, make);
  assert.equal(await remember('b', 1000, make), 2);
  assert.equal(await remember('a', 1000, make), 4);
});

test('with stale, a value past its window is handed over while a new one is made', async () => {
  let clock = 0;
  let made = 0;
  const remember = keep<number>(10, { stale: true, now: () => clock });
  const make = async () => ++made;

  assert.equal(await remember('a', 100, make), 1);
  clock = 101;
  assert.equal(await remember('a', 100, make), 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await remember('a', 100, make), 2);
  assert.equal(made, 2);
});

test('with stale, a failed remake leaves the old value and is tried again', async () => {
  let clock = 0;
  let attempt = 0;
  const remember = keep<number>(10, { stale: true, now: () => clock });
  const make = async () => {
    attempt += 1;
    if (attempt === 2) throw new Error('remake fails');
    return attempt;
  };

  assert.equal(await remember('a', 100, make), 1);
  clock = 101;
  assert.equal(await remember('a', 100, make), 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await remember('a', 100, make), 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await remember('a', 100, make), 3);
});
