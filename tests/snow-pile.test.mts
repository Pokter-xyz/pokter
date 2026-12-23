import assert from 'node:assert/strict';
import { test } from 'node:test';

import { drop, emptyPile, PILE_COLUMNS, pileSize, shed } from '../src/features/season/pile';

const middle = Math.floor(PILE_COLUMNS / 2);
/** Turns left, right, left, so a run is the same every time. */
const coin = () => {
  let left = false;
  return () => ((left = !left) ? 0 : 1);
};

test('grains dropped in one place make a slope, not a tower', () => {
  const pile = emptyPile();
  const flip = coin();
  for (let i = 0; i < 20; i += 1) drop(pile, middle, flip);
  assert.equal(Math.max(...pile), pile[middle]);
  for (let i = 1; i < pile.length; i += 1) assert.ok(Math.abs(pile[i]! - pile[i - 1]!) <= 2, pile.join(' '));
});

test('a full heap spills: it stops growing however much more snow lands', () => {
  const pile = emptyPile();
  const flip = coin();
  let lost = 0;
  for (let i = 0; i < 600; i += 1) if (!drop(pile, middle, flip)) lost += 1;
  assert.equal(pileSize(pile) + lost, 600, 'every grain is on the heap or off it');
  const full = pileSize(pile);
  assert.ok(lost > 0 && full < 80, `${full} held`);
  for (let i = 0; i < 100; i += 1) drop(pile, middle, flip);
  assert.ok(pileSize(pile) - full <= 2);
});

test('shaking takes grains from the top until there are none', () => {
  const pile = emptyPile();
  const flip = coin();
  for (let i = 0; i < 12; i += 1) drop(pile, middle, flip);
  assert.equal(shed(pile, 1)[0], middle);
  assert.equal(pileSize(pile), 11);
  assert.equal(shed(pile, Infinity).length, 11);
  assert.equal(pileSize(pile), 0);
  assert.deepEqual(shed(pile, 5), []);
});
