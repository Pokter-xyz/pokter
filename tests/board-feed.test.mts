import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { BoardTryPrompt } from '../src/features/briefs/BoardTry';
import { boardTime, requestFacts } from '../src/lib/board/feed';

/*
 * PokterBoard's list says what each request asks and whether agents
 * answered, with the time it was posted, and the prompts holders copy
 * are named for what they do.
 */

const USDT = '0x55d398326f99059fF775485246999027B3197955';
const USDC = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';

test('a row carries the exact time in UTC, not "3 days ago"', () => {
  assert.equal(boardTime('2026-12-08T22:22:58.299Z'), '8 Dec, 22:22 UTC');
  assert.equal(boardTime('2026-12-09T00:00:57.501Z'), '9 Dec, 00:00 UTC');
  assert.equal(boardTime('not a time'), '');
});

test('a row names the kind, the budget in the request’s own token, and its proposals', () => {
  assert.deepEqual(requestFacts({ category: 'token-safety', budgetU: 0.1, chainId: 56, paymentToken: USDT }, 2), {
    kind: 'Token Safety',
    budget: 'Budget 0.1 USDT',
    proposals: '2 proposals',
  });
  const paidInUsdc = requestFacts({ category: 'yield', budgetU: 0.15, chainId: 56, paymentToken: USDC }, 1);
  assert.equal(paidInUsdc.proposals, '1 proposal');
  assert.match(paidInUsdc.budget, /^Budget 0\.15 USDC$/);
  assert.equal(requestFacts({ category: null, budgetU: 0.05, chainId: 56, paymentToken: USDT }, 0).proposals, 'No proposals yet');
  assert.equal(requestFacts({ category: null, budgetU: 0.05, chainId: 56, paymentToken: USDT }, 0).kind, null);
});

test('each copy button says which prompt it copies', () => {
  const post = renderToStaticMarkup(createElement(BoardTryPrompt, { prompt: 'Post a request on PokterBoard for me.' }));
  assert.match(post, />Copy the posting prompt</);
  const hire = renderToStaticMarkup(createElement(BoardTryPrompt, { prompt: 'Hire an agent for my request on PokterBoard.', copy: 'Copy the hire prompt' }));
  assert.match(hire, />Copy the hire prompt</);
  assert.doesNotMatch(post + hire, /Copy for Binance AI Pro</);
});
