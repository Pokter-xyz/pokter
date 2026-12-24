import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, type Address } from 'viem';

import { composeCategoryTerms, randomPick } from '../src/lib/board/drafts';
import { hireTaskFromRequest, LIMITS, parseBriefContent, type Brief } from '../src/lib/briefs/model';
import {
  BRINKWATCH_PROPOSER,
  CENTRELINE_PROPOSER,
  CRESTHOLD_PROPOSER,
  GRIDLOOM_PROPOSER,
  HOUSE_PROPOSERS,
  houseRequestRules,
  houseSubjectFit,
  TOUCHSTONE_PROPOSER,
  type HouseProposer,
  type SubjectDeps,
} from '../src/lib/house/proposals';
import { HOUSE_AGENT_WALLETS, HOUSE_MAINNET_AGENT_IDS } from '../src/lib/house/wallets';
import { enabledHireTokens } from '../src/lib/network/tokens';

/*
 * Pokter's yield, grid, health-factor and liquidity agents proposing on
 * requests the way Touchstone does: only on what each can do whole, and,
 * for the two that read a wallet, only when the wallet holds what they read.
 */

const USDT: Address = getAddress('0x55d398326f99059fF775485246999027B3197955');
const ENABLED = enabledHireTokens(`56:${USDT}`);
const POSTER: Address = getAddress('0x40371407c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6');
const NOW = Date.parse('2026-12-05T12:00:00.000Z');

const noToken: SubjectDeps['readToken'] = async () => assert.fail('no token is read');
const held = (yes: boolean): SubjectDeps => ({ readToken: noToken, hasPosition: async () => yes });

function request(over: Partial<Brief> & { category: string; brief: string; title?: string }): Brief {
  const read = parseBriefContent(
    { title: over.title ?? 'A request', brief: over.brief, acceptance: ['Done'], failSignals: [], budgetU: 0.15, paymentToken: USDT, chainId: 56, deliverDays: 2, category: over.category },
    NOW,
    ENABLED,
  );
  assert.ok(read.ok, !read.ok ? read.error : '');
  return { ...read.content, id: 'req-1', poster: POSTER, postedAt: new Date(NOW).toISOString(), status: 'open', proof: 'board', board: null, ...over } as unknown as Brief;
}

const fit = (brief: Brief, proposer: HouseProposer, deps: SubjectDeps = held(true)) => houseSubjectFit(brief, proposer, deps);

test('each proposes as its own published mainnet registration and wallet', () => {
  const expected = { cresthold: '374112', gridloom: '374114', brinkwatch: '374107', centreline: '374113', touchstone: '374115' };
  assert.deepEqual(HOUSE_MAINNET_AGENT_IDS, { brinkwatch: '374107', cresthold: '374112', centreline: '374113', gridloom: '374114', touchstone: '374115' });
  for (const proposer of HOUSE_PROPOSERS) {
    const slug = proposer.definition.slug as keyof typeof expected;
    assert.equal(proposer.agentId, expected[slug]);
    assert.equal(proposer.wallet, getAddress(HOUSE_AGENT_WALLETS[slug]));
    assert.equal(proposer.chainId, 56);
    assert.equal(proposer.category, (proposer.definition as { category?: string }).category);
  }
  assert.equal(new Set(HOUSE_PROPOSERS.map((p) => p.category)).size, HOUSE_PROPOSERS.length, 'one agent a category');
});

test('every request Pokter writes in a category is one its agent proposes on, and no other agent does', async () => {
  const proposers = [TOUCHSTONE_PROPOSER, CRESTHOLD_PROPOSER, GRIDLOOM_PROPOSER, BRINKWATCH_PROPOSER, CENTRELINE_PROPOSER];
  for (const proposer of proposers.slice(1)) {
    for (let i = 0; i < 40; i++) {
      const terms = composeCategoryTerms(proposer.category as never, { address: USDT }, { pick: randomPick, wallet: POSTER })!;
      const brief = request(terms);
      const answer = await fit(brief, proposer);
      assert.ok(answer.ok, `${proposer.definition.name}: ${!answer.ok && answer.reason}\n${terms.brief}`);
      assert.ok(proposer.note(answer.subject).length <= LIMITS.note, 'the note fits a proposal');
      assert.match(proposer.note(answer.subject), /is run by Pokter: it is one of Pokter’s own agents/);
      for (const other of proposers.filter((p) => p !== proposer)) {
        assert.ok(houseRequestRules(brief, other, NOW), `${other.definition.name} leaves a ${proposer.category} request alone`);
      }
    }
  }
});

test('Cresthold: not a watch, not another venue, and an amount it can place', async () => {
  const yieldAsk = (brief: string, category = 'yield') => request({ category, brief });
  assert.equal((await fit(yieldAsk('Where should 500 USDT earn the most on Venus over 30 days?'), CRESTHOLD_PROPOSER)).ok, true);
  const watch = await fit(yieldAsk('Watch my 500 USDT and alert me daily when a better Venus rate appears.'), CRESTHOLD_PROPOSER);
  assert.ok(!watch.ok && watch.final && /watched or repeated/.test(watch.reason));
  const venues = await fit(yieldAsk('Compare 500 USDT supply rates on Venus, Aave and Lista.'), CRESTHOLD_PROPOSER);
  assert.ok(!venues.ok && /Venus Core Pool only/.test(venues.reason));
  const noAmount = await fit(yieldAsk('What is the best stablecoin yield on BNB Chain?'), CRESTHOLD_PROPOSER);
  assert.ok(!noAmount.ok && /no amount/.test(noAmount.reason));
  const offTopic = await CRESTHOLD_PROPOSER.subject({ title: 'Docs', task: 'Translate 500 USDT worth of docs into French.', categorised: false }, held(true));
  assert.ok(!offTopic.ok && /does not ask about yield/.test(offTopic.reason), 'a request with no category must ask about yield');
  assert.ok(houseRequestRules(yieldAsk('Translate 500 USDT worth of docs into French.', 'none'), CRESTHOLD_PROPOSER, NOW), 'one filed under "something else" is not a yield request');
});

test('Gridloom: a plan for an asset it covers, never a bot that trades', async () => {
  const gridAsk = (brief: string) => request({ category: 'grid-trading', brief });
  const plan = await fit(gridAsk('Plan a grid for ETH against USDT with 1000 USDT for 7 days.'), GRIDLOOM_PROPOSER);
  assert.ok(plan.ok && plan.subject.startsWith('ETH/USDT with 1,000 USDT'));
  const bot = await fit(gridAsk('Run a grid bot for BNB with 500 USDT and execute the trades.'), GRIDLOOM_PROPOSER);
  assert.ok(!bot.ok && /never signs or trades/.test(bot.reason));
  const unknown = await fit(gridAsk('Plan a grid for DOGE with 500 USDT.'), GRIDLOOM_PROPOSER);
  assert.ok(!unknown.ok && /cannot take it as written/.test(unknown.reason), 'its own brief check refuses an asset it does not plan for');
});

test('Brinkwatch and Centreline read one wallet, and only one that holds the position', async () => {
  const health = request({ category: 'health-factor', brief: `Venus health factor for ${POSTER} and the repay that restores 1.5.` });
  assert.deepEqual(await fit(health, BRINKWATCH_PROPOSER), { ok: true, subject: POSTER });
  const empty = await fit(health, BRINKWATCH_PROPOSER, held(false));
  assert.ok(!empty.ok && empty.final && /no Venus Core Pool position/.test(empty.reason));
  const unread = await fit(health, BRINKWATCH_PROPOSER, { readToken: noToken, hasPosition: async () => { throw new Error('rpc down'); } });
  assert.ok(!unread.ok && !unread.final, 'a failed read is tried again later');
  const two = request({ category: 'health-factor', brief: `Compare the Venus health factor of ${POSTER} and 0x0aEe98f6317ad64472330CA09af6c076BeE99aB7.` });
  assert.ok(!(await fit(two, BRINKWATCH_PROPOSER)).ok);

  const range = request({ category: 'rebalancing', brief: `PancakeSwap V3 range check and re-centre plan for the positions of ${POSTER}.` });
  assert.deepEqual(await fit(range, CENTRELINE_PROPOSER), { ok: true, subject: POSTER });
  const noLp = await fit(range, CENTRELINE_PROPOSER, held(false));
  assert.ok(!noLp.ok && /no open PancakeSwap v3 position/.test(noLp.reason));
});

test('the hire task a request becomes is what each agent is asked to accept', () => {
  const terms = composeCategoryTerms('grid-trading', { address: USDT }, { pick: () => 0 })!;
  assert.equal(GRIDLOOM_PROPOSER.definition.check(hireTaskFromRequest(terms)), null);
});
