import assert from 'node:assert/strict';
import test from 'node:test';

import { clipAtWord, openingThought } from '../src/lib/ui/clip';

test('short text is untouched', () => {
  assert.equal(clipAtWord('Ranks Venus markets', 50), 'Ranks Venus markets');
});

test('a cut ends on a whole word and says it was cut', () => {
  const out = clipAtWord('Ranks every Venus core-pool market by supply APY and gas cost', 30);
  assert.ok(out.endsWith('…'));
  assert.ok(out.length <= 30);
  assert.ok('Ranks every Venus core-pool market by supply APY and gas cost'.startsWith(out.slice(0, -1)));
  assert.doesNotMatch(out, /\s…$/);
});

test('one long token is cut where it must be', () => {
  const out = clipAtWord(`0x${'a'.repeat(80)}`, 20);
  assert.equal(out.length, 20);
});

test('the line under a name is the first complete thought, never half of one', () => {
  assert.equal(openingThought('Checks a BNB Chain token before you buy: simulates a real buy and sell, and reads who owns it.'), 'Checks a BNB Chain token before you buy.');
  assert.equal(openingThought('Yield optimisation for stablecoins on BNB Chain. Finds where an amount earns the most.'), 'Yield optimisation for stablecoins on BNB Chain.');
  assert.equal(openingThought('Read-only token safety assessments for buyers'), 'Read-only token safety assessments for buyers');
  assert.equal(openingThought('Want a second opinion on a token? Ask here first.'), 'Want a second opinion on a token?');
});

test('a version number or a short opening is not mistaken for the end of a thought', () => {
  assert.equal(openingThought('Rebalancing for v3.1 pools on BNB Chain. Checks every position.'), 'Rebalancing for v3.1 pools on BNB Chain.');
  assert.equal(openingThought('Note: it reads a wallet and reports what it holds.'), 'Note: it reads a wallet and reports what it holds.');
});

test('a long first sentence is cut at a comma or a word and says so', () => {
  const long = 'Checks any BNB Chain token for honeypot risk, buy and sell taxes, owner powers, holder concentration and liquidity, then returns a verdict with reasons.';
  assert.equal(openingThought(long), 'Checks any BNB Chain token for honeypot risk, buy and sell taxes, owner powers, holder concentration and liquidity…');
  assert.ok(openingThought('word '.repeat(60)).endsWith('word…'));
});

test('a title on its own line and a link are passed over', () => {
  assert.equal(openingThought('ELITE COIN SNIPER BOT\n\nThe bot trades token launches on BNB Chain. It is fast.'), 'The bot trades token launches on BNB Chain.');
  assert.equal(openingThought('https://example.com Reads a wallet and reports its health.'), 'Reads a wallet and reports its health.');
  assert.equal(openingThought(''), '');
});
