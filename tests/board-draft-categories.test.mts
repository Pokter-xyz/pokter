import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, type Address } from 'viem';

import {
  chooseDraftCategory,
  composeCategoryTerms,
  composeDraftTerms,
  categoryAnswerer,
  DRAFT_ANSWERERS,
  DRAFT_CATEGORIES,
  enabledDraftCategories,
  randomPick,
  type DraftCategory,
} from '../src/lib/board/drafts';
import { DRAFT_TOKENS } from '../src/lib/board/draft-tokens';
import { otherKindsLines } from '../src/lib/board/try-reply';
import { hireTaskFromRequest, parseBriefContent, requestCategoryOf } from '../src/lib/briefs/model';
import { brinkwatch } from '../src/lib/house/agents/brinkwatch';
import { readBrief as readBrinkwatchBrief } from '../src/lib/house/agents/brinkwatch-report';
import { centreline } from '../src/lib/house/agents/centreline';
import { readCentrelineBrief } from '../src/lib/house/agents/centreline-math';
import { cresthold } from '../src/lib/house/agents/cresthold';
import { readCrestholdBrief } from '../src/lib/house/agents/cresthold-math';
import { gridloom } from '../src/lib/house/agents/gridloom';
import { readGridBrief } from '../src/lib/house/agents/gridloom-math';
import { touchstone } from '../src/lib/house/agents/touchstone';
import { enabledHireTokens } from '../src/lib/network/tokens';

/*
 * The requests Pokter writes for PokterBoard in each category, read the
 * way each house agent reads the task it is hired with: every one must be
 * a request its agent can do whole, budgeted at or above its price.
 */

const USDT: Address = getAddress('0x55d398326f99059fF775485246999027B3197955');
const ENABLED = enabledHireTokens(`56:${USDT}`);
const WALLET: Address = getAddress('0x40371407c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6');
const NOW = Date.parse('2026-12-05T12:00:00.000Z');
const AGENTS = { 'token-safety': touchstone, yield: cresthold, 'grid-trading': gridloom, 'health-factor': brinkwatch, rebalancing: centreline } as const;

function many(category: DraftCategory, times = 300) {
  return Array.from({ length: times }, () => composeCategoryTerms(category, { address: USDT }, { pick: randomPick, wallet: WALLET })!);
}

test('every kind reads as a request, in its own category, budgeted at or above its agent’s price, and its agent accepts the task', () => {
  for (const category of DRAFT_CATEGORIES) {
    for (const terms of many(category)) {
      const read = parseBriefContent(terms, NOW, ENABLED);
      assert.ok(read.ok, `${category}: ${!read.ok && read.error}`);
      assert.equal(requestCategoryOf(read.content.category), category);
      assert.ok(read.content.budgetU >= DRAFT_ANSWERERS[category].priceU, `${category} budget ${read.content.budgetU}`);
      const task = hireTaskFromRequest(read.content);
      assert.equal(AGENTS[category].check(task), null, `${category} rejects: ${task}`);
    }
  }
});

test('a yield request is read by Cresthold as the amount and stablecoin it names, with no other figure mistaken for it', () => {
  for (const terms of many('yield')) {
    const question = readCrestholdBrief(hireTaskFromRequest({ ...terms, acceptance: terms.acceptance, failSignals: terms.failSignals }))!;
    const [, amount, coin] = terms.brief.match(/(\d+) (USDT|USDC|FDUSD)/)!;
    assert.equal(question.amount, Number(amount));
    assert.equal(question.asset, coin);
    assert.ok([30, 60, 90].includes(question.holdingDays), `days ${question.holdingDays}`);
  }
});

test('a grid request is read by Gridloom as its own asset and budget, never as BNB from "BNB Chain" and never with a price band it did not ask for', () => {
  for (const terms of many('grid-trading')) {
    const task = hireTaskFromRequest(terms);
    const question = readGridBrief(task)!;
    const named = terms.brief.match(/\b(BNB|ETH|BTC|CAKE)\b/)![1];
    assert.equal(question.base, readGridBrief(`${named} 100 USDT`)!.base, task);
    assert.equal(question.budgetUsd, Number(terms.brief.match(/(\d+) USDT/)![1]));
    assert.ok(question.range === null || 'pct' in question.range, 'no lower-upper band read from a figure');
  }
});

test('health-factor and rebalancing requests read the poster’s own wallet, and are not written without one', () => {
  for (const terms of many('health-factor')) {
    const read = readBrinkwatchBrief(hireTaskFromRequest(terms));
    assert.equal(read.account, WALLET);
    assert.equal(read.target, 1.5);
    assert.equal(hireTaskFromRequest(terms).match(/0x[0-9a-fA-F]{40}/g)?.length, 1, 'the only address named');
  }
  for (const terms of many('rebalancing')) assert.equal(readCentrelineBrief(hireTaskFromRequest(terms)).account, WALLET);
  assert.equal(composeCategoryTerms('health-factor', { address: USDT }, { wallet: null }), null);
  assert.equal(composeCategoryTerms('rebalancing', { address: USDT }), null);
});

test('the names and prices the replies use are each agent’s own', () => {
  for (const category of DRAFT_CATEGORIES) {
    const agent = AGENTS[category];
    assert.equal(DRAFT_ANSWERERS[category].priceU, agent.priceU, category);
    assert.ok(agent.name.startsWith(DRAFT_ANSWERERS[category].name), agent.name);
    assert.equal(agent.category, category);
  }
  const yieldTerms = composeCategoryTerms('yield', { address: USDT }, { pick: () => 0 })!;
  const read = parseBriefContent(yieldTerms, NOW, ENABLED);
  assert.ok(read.ok);
  const answerer = categoryAnswerer(read.content);
  assert.match(answerer.sentence, /^Cresthold, Pokter’s yield agent, proposes to do it for 0\.1 USDT/);
  assert.equal(answerer.touchstone, false);
});

test('the kind chosen: the one asked for when it can be written, a position the holder has, else the kind written least lately', () => {
  const open: DraftCategory[] = ['token-safety', 'yield', 'grid-trading'];
  assert.equal(chooseDraftCategory({ asked: 'yield', eligible: open, recent: [] }), 'yield');
  assert.equal(chooseDraftCategory({ asked: 'health-factor', eligible: [...open, 'health-factor'], recent: [] }), 'health-factor');
  assert.equal(chooseDraftCategory({ eligible: [...open, 'rebalancing'], recent: [] }), 'rebalancing', 'their own position first');
  const notAllowed = chooseDraftCategory({ asked: 'health-factor', eligible: open, recent: ['token-safety', 'yield'] });
  assert.equal(notAllowed, 'grid-trading', 'a kind that cannot be written falls back to the least written');
  assert.equal(chooseDraftCategory({ eligible: open, recent: ['token-safety', 'token-safety', 'yield', 'grid-trading'] , pick: () => 0 }), 'yield');
  assert.equal(chooseDraftCategory({ eligible: [], recent: [] }), null);
});

test('the kinds switched on: all by default, only real ones when named, and token checks when none named is real', () => {
  assert.deepEqual(enabledDraftCategories(undefined), [...DRAFT_CATEGORIES]);
  assert.deepEqual(enabledDraftCategories(' yield , grid-trading,nonsense'), ['yield', 'grid-trading']);
  assert.deepEqual(enabledDraftCategories('nonsense'), ['token-safety']);
});

test('a token check leaves out the tokens handed out lately, until every one has been', () => {
  const avoid = new Set(DRAFT_TOKENS.slice(1).map((t) => t.address.toLowerCase()));
  for (let i = 0; i < 20; i++) assert.ok(composeDraftTerms({ address: USDT }, randomPick, avoid).brief.includes(DRAFT_TOKENS[0].address));
  const all = new Set(DRAFT_TOKENS.map((t) => t.address.toLowerCase()));
  const again = composeDraftTerms({ address: USDT }, randomPick, all).brief;
  assert.ok(DRAFT_TOKENS.some((t) => again.includes(t.address)), 'all given: any token again');
});

test('the reply offers the other kinds as links that prepare one, each named with its agent', () => {
  const lines = otherKindsLines('https://pokter.xyz', WALLET, ['yield', 'health-factor']);
  assert.match(lines[0], /different kind of request/);
  assert.ok(lines[1].endsWith(`https://pokter.xyz/board/try.txt?wallet=${WALLET}&new=1&kind=yield`));
  assert.match(lines[1], /answered by Cresthold/);
  assert.match(lines[2], /your own Venus loan.*Brinkwatch/);
  assert.deepEqual(otherKindsLines('https://pokter.xyz', WALLET, []), []);
});
