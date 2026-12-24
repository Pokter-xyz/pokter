import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { displaySymbol, knownTokens } from '../src/lib/network/tokens.ts';
import { Coin } from '../src/ui/Coin.tsx';

const draw = (symbol: string) => renderToStaticMarkup(createElement(Coin, { symbol }));

test('every token a hire can be paid with has its own logo drawn, and BNB on both networks', () => {
  const symbols = [...new Set([...[56, 97].flatMap(knownTokens).filter((t) => t.hireEligible).map(displaySymbol), 'BNB'])];
  assert.ok(symbols.length >= 5);
  /* A letter on a plain disc is the stand-in for a logo nobody has drawn yet. */
  for (const symbol of symbols) assert.ok(!draw(symbol).includes('<text'), `${symbol} is still the stand-in`);
  assert.equal(new Set(symbols.map((s) => draw(s).replace(/data-coin="[^"]*"/, ''))).size, symbols.length, 'no two alike');
  assert.equal(draw('tBNB').replace('tBNB', 'BNB'), draw('BNB'));
});

test('a token with no logo yet gets its first letter, and the coin is never read out twice', () => {
  assert.match(draw('$NEW'), /<text[^>]*>N<\/text>/);
  assert.match(draw('USDT'), /aria-hidden="true"/);
});
