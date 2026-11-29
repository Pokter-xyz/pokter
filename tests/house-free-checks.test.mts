import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, type Address } from 'viem';

import { hireTaskFromRequest, type Brief } from '../src/lib/briefs/model';
import { requestDetail } from '../src/lib/briefs/public-view';
import { TOUCHSTONE_NOT_CHECKED } from '../src/lib/house/agents/touchstone';
import {
  FREE_CHECK_NOTE,
  freeChecksOffered,
  freeChecksOn,
  freeCheckView,
  HOUSE_CHECK_MAX_RETRIES,
  HOUSE_CHECK_RETRY_AFTER_MS,
  HOUSE_CHECKS_PER_DAY,
  HOUSE_CHECKS_PER_RUN,
  houseChecker,
  runHouseChecks,
  TOUCHSTONE_CHECKER,
  utcDay,
  type HouseCheck,
  type HouseCheckDeps,
  type HouseCheckMemory,
  type HouseChecker,
} from '../src/lib/house/free-checks';
import { houseProposalFit, TOUCHSTONE_PROPOSER, type HouseProposalDeps } from '../src/lib/house/proposals';
import type { HouseResult } from '../src/lib/house/types';

/*
 * Free token checks for Agent ID holders: Pokter runs Touchstone's
 * read-only check on an open request posted on PokterBoard that Touchstone
 * can do, once, and keeps exactly what it returned. One a day per poster,
 * a cap a day across Pokter, five a run; a chain that could not be read is
 * tried again a few times, and a request it cannot check is ruled out once.
 * Touchstone then never proposes a paid check on the same request.
 */

const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const USDT = getAddress('0x55d398326f99059fF775485246999027B3197955');
const CAKE = getAddress('0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82');
const SOME_WALLET = getAddress('0x7751be7b2ba4141d5e32ef14e9e5cc73e9d7bf0c');
const POSTER = getAddress('0x2b5ad5c4795c026514f8317c7a215e218dccd6cf');
const TEAM_AGENTIC_WALLET = getAddress('0x564cbb1c360Af36681591F47AF469913B6364431');
const poster = (n: number) => getAddress(`0x${(0x1000 + n).toString(16).padStart(40, '0')}`);

function request(overrides: Partial<Brief> = {}): Brief {
  return {
    id: 'req-1',
    poster: POSTER,
    title: 'Is this token safe to buy?',
    brief: `Check the BNB Chain token ${CAKE} before I buy: is it a honeypot, and what are its taxes?`,
    acceptance: ['States Safe, Caution or Avoid with the reasons'],
    failSignals: [],
    budgetU: 0.2,
    paymentToken: USDT,
    budgetRaw: '200000000000000000',
    chainId: 56,
    deliverDays: 3,
    closesAt: null,
    category: 'token-safety',
    targetBuilder: null,
    signature: '0x',
    proof: 'board',
    state: 'open',
    postedAt: new Date(NOW - 3_600_000).toISOString(),
    awardedBidId: null,
    board: { requestId: '7', tx: `0x${'ab'.repeat(32)}`, expiresAt: new Date(NOW + 7 * 86_400_000).toISOString(), closedTx: null },
    ...overrides,
  };
}

/** What Touchstone returns for a token with no PancakeSwap v2 pool: shaped as its `run` shapes it. */
function touchstoneContent(token: Address = CAKE): Record<string, unknown> {
  return {
    token,
    name: 'PancakeSwap Token',
    symbol: 'Cake',
    verdict: 'Caution',
    reasons: [
      { level: 'caution', finding: 'No PancakeSwap v2 pair with WBNB, so a buy and sell could not be simulated. Taxes and sellability are unverified.' },
      { level: 'ok', finding: 'No owner function and no mint, blacklist, fee or pause functions were found.' },
    ],
    measured: { buy_tax_pct: null, sell_tax_pct: null, honeypot: null, owner: null, owner_renounced: false, owner_powers: [], upgradable: false, liquidity_usd: null, lp_burned_pct: null, supply: 1000, holdings_pct: { owner: null, burned: 0, in_v2_pool: null } },
    as_of: { block: '70000000', time: new Date(NOW - 5_000).toISOString() },
    sources: ['No PancakeSwap v2 WBNB pair'],
    not_checked: [...TOUCHSTONE_NOT_CHECKED],
  };
}

function memory(): HouseCheckMemory & { rows: Map<string, HouseCheck> } {
  const rows = new Map<string, HouseCheck>();
  return {
    rows,
    check: (briefId, agent) => rows.get(`${briefId}:${agent}`) ?? null,
    publishedBetween: (from, to, who) =>
      [...rows.values()].filter((row) => row.outcome === 'checked' && row.ranAt >= from && row.ranAt < to && (who === undefined || row.poster === who.toLowerCase())).length,
    record: (entry) => {
      const key = `${entry.briefId}:${entry.agent}`;
      const prior = rows.get(key);
      if (prior && prior.outcome !== 'failed') return;
      rows.set(key, { ...entry, attempts: (prior?.attempts ?? 0) + 1 });
    },
  };
}

function harness(overrides: Partial<HouseCheckDeps> = {}) {
  const reads: string[] = [];
  const runs: Array<{ agent: string; task: string; returned: HouseResult }> = [];
  let clock = NOW;
  const deps: HouseCheckDeps = {
    now: () => clock,
    enabled: true,
    readToken: async (address) => {
      reads.push(address);
      return address === CAKE ? { token: true, symbol: 'Cake', decimals: 18 } : { token: false, reason: 'it has no contract code on BNB Chain, so it is a wallet or an unused address, not a token' };
    },
    run: async (checker: HouseChecker, task: string) => {
      const returned: HouseResult = { ok: true, content: touchstoneContent() };
      runs.push({ agent: checker.definition.slug, task, returned });
      return returned;
    },
    ...overrides,
  };
  return { deps, reads, runs, at: (ms: number) => (clock = ms) };
}

const run = (requests: Brief[], remembered: HouseCheckMemory, deps: HouseCheckDeps) =>
  runHouseChecks({ checkers: [TOUCHSTONE_CHECKER], openRequests: () => requests, memory: remembered, deps });

test('an open token-safety request posted on PokterBoard is checked, and what is kept is exactly what Touchstone returned', async () => {
  const h = harness();
  const remembered = memory();
  const brief = request();
  const report = await run([brief], remembered, h.deps);

  assert.equal(report.checked, 1);
  assert.deepEqual(report.tried.map((t) => [t.request, t.outcome, t.verdict]), [['req-1', 'checked', 'Caution']]);
  assert.equal(h.runs.length, 1);
  assert.equal(h.runs[0].agent, 'touchstone');
  assert.equal(h.runs[0].task, hireTaskFromRequest(brief), 'the task a hire from this request would carry');
  const kept = remembered.rows.get('req-1:touchstone');
  assert.equal(kept?.outcome, 'checked');
  assert.equal(kept?.poster, POSTER.toLowerCase());
  assert.equal(kept?.ranAt, new Date(NOW).toISOString());
  assert.ok(h.runs[0].returned.ok);
  assert.equal(kept?.content, h.runs[0].returned.content, 'the run’s own content, not a copy reshaped');
  assert.equal(JSON.stringify(kept?.content), JSON.stringify(touchstoneContent()));
});

test('a request not posted on PokterBoard is never looked at, even one its poster also put on the board', async () => {
  const h = harness();
  const remembered = memory();
  const signed = request({ id: 'signed', proof: 'signature', board: null });
  const signedThenPosted = request({ id: 'signed-then-posted', proof: 'signature' });
  const report = await run([signed, signedThenPosted], remembered, h.deps);
  assert.deepEqual(report.tried, []);
  assert.deepEqual(h.reads, []);
  assert.equal(h.runs.length, 0);
  assert.equal(remembered.rows.size, 0, 'nothing to remember about a request the checks are not for');
});

test('a request in another category is ruled out once, without reading the chain', async () => {
  const h = harness();
  const remembered = memory();
  const yieldRequest = request({ category: 'yield' });
  const first = await run([yieldRequest], remembered, h.deps);
  assert.deepEqual(first.tried.map((t) => t.outcome), ['unfit']);
  assert.match(first.tried[0].reason, /Yield/);
  assert.deepEqual(h.reads, []);
  assert.equal(remembered.rows.get('req-1:touchstone')?.outcome, 'unfit');
  h.at(NOW + 86_400_000);
  assert.deepEqual((await run([yieldRequest], remembered, h.deps)).tried, [], 'not looked at again');
});

test('a wallet is not a token: ruled out once, and Touchstone never runs on it', async () => {
  const h = harness();
  const remembered = memory();
  const wallet = request({ brief: `Check ${SOME_WALLET} before I buy: is it a honeypot?` });
  const first = await run([wallet], remembered, h.deps);
  assert.deepEqual(first.tried.map((t) => t.outcome), ['unfit']);
  assert.match(first.tried[0].reason, /is not a token Touchstone can check: it has no contract code/);
  assert.equal(h.runs.length, 0);
  assert.equal(remembered.rows.get('req-1:touchstone')?.outcome, 'unfit');
  h.reads.length = 0;
  h.at(NOW + 2 * 3_600_000);
  assert.deepEqual((await run([wallet], remembered, h.deps)).tried, []);
  assert.deepEqual(h.reads, [], 'the chain is not read again for it');
});

test('a request from one of Pokter’s own wallets gets no free check', async () => {
  const h = harness();
  const remembered = memory();
  const report = await run([request({ poster: TEAM_AGENTIC_WALLET })], remembered, h.deps);
  assert.deepEqual(report.tried.map((t) => t.outcome), ['unfit']);
  assert.match(report.tried[0].reason, /Pokter’s own wallets/);
  assert.equal(h.runs.length, 0);
});

test('a request already checked is not checked again', async () => {
  const h = harness();
  const remembered = memory();
  await run([request()], remembered, h.deps);
  h.at(NOW + 3_600_000);
  assert.deepEqual((await run([request()], remembered, h.deps)).tried, []);
  h.at(NOW + 3 * 86_400_000);
  assert.deepEqual((await run([request()], remembered, h.deps)).tried, []);
  assert.equal(h.runs.length, 1);
  assert.equal(remembered.rows.get('req-1:touchstone')?.attempts, 1);
});

test('one free check per poster a UTC day: a second request waits for the next day, unrecorded', async () => {
  const h = harness();
  const remembered = memory();
  const newer = request({ id: 'newer', postedAt: new Date(NOW - 60_000).toISOString() });
  const older = request({ id: 'older', postedAt: new Date(NOW - 120_000).toISOString() });
  const someoneElse = request({ id: 'someone-else', poster: poster(1), postedAt: new Date(NOW - 180_000).toISOString() });

  const first = await run([older, someoneElse, newer], remembered, h.deps);
  assert.deepEqual(first.tried.map((t) => [t.request, t.outcome]), [['newer', 'checked'], ['older', 'limited'], ['someone-else', 'checked']], 'newest first; the limit is per poster');
  assert.equal(remembered.rows.has('older:touchstone'), false, 'a deferral is not a try');

  h.at(Date.parse('2026-11-29T23:59:00.000Z'));
  assert.deepEqual((await run([older, someoneElse, newer], remembered, h.deps)).tried.map((t) => [t.request, t.outcome]), [['older', 'limited']]);

  h.at(Date.parse('2026-11-30T00:01:00.000Z'));
  const nextDay = await run([older, someoneElse, newer], remembered, h.deps);
  assert.deepEqual(nextDay.tried.map((t) => [t.request, t.outcome]), [['older', 'checked']]);
});

test('the day’s cap across Pokter stops the run; the rest wait for the next day, unrecorded', async () => {
  const h = harness();
  const remembered = memory();
  for (let i = 0; i < HOUSE_CHECKS_PER_DAY; i++) {
    remembered.record({ briefId: `earlier-${i}`, agent: 'touchstone', poster: poster(100 + i).toLowerCase(), outcome: 'checked', reason: '', content: touchstoneContent(), ranAt: new Date(NOW - 3_600_000).toISOString() });
  }
  const report = await run([request()], remembered, h.deps);
  assert.equal(HOUSE_CHECKS_PER_DAY, 200);
  assert.equal(report.stopped, 'daily-cap');
  assert.equal(report.waiting, 1);
  assert.deepEqual(report.tried, []);
  assert.deepEqual(h.reads, []);
  assert.equal(h.runs.length, 0);
  assert.equal(remembered.rows.has('req-1:touchstone'), false);

  h.at(Date.parse('2026-11-30T00:05:00.000Z'));
  assert.deepEqual((await run([request()], remembered, h.deps)).tried.map((t) => t.outcome), ['checked'], 'a new day, a new cap');
});

test('at most five checks a run, newest first; the rest wait for the next run', async () => {
  const h = harness();
  const remembered = memory();
  const requests = Array.from({ length: 7 }, (_, i) => request({ id: `req-${i}`, poster: poster(i), postedAt: new Date(NOW - (i + 1) * 60_000).toISOString() }));
  const report = await run([...requests].reverse(), remembered, h.deps);
  assert.equal(HOUSE_CHECKS_PER_RUN, 5);
  assert.deepEqual(report.tried.map((t) => t.request), ['req-0', 'req-1', 'req-2', 'req-3', 'req-4']);
  assert.equal(report.checked, 5);
  assert.equal(report.stopped, 'check-limit');
  assert.equal(report.waiting, 2);
  const next = await run(requests, remembered, h.deps);
  assert.deepEqual(next.tried.map((t) => t.request), ['req-5', 'req-6']);
});

test('a check that could not read the chain is tried three more times, half an hour apart, then left', async () => {
  const h = harness({
    run: async () => {
      throw new Error('HTTP request failed.\n\nURL: https://bsc-rpc.publicnode.com\nVersion: viem@2');
    },
  });
  const remembered = memory();
  const tries: number[] = [];
  for (const minutes of [0, 10, 31, 45, 62, 93, 124, 200]) {
    h.at(NOW + minutes * 60_000);
    if ((await run([request()], remembered, h.deps)).tried.length > 0) tries.push(minutes);
  }
  assert.equal(HOUSE_CHECK_MAX_RETRIES, 3);
  assert.equal(HOUSE_CHECK_RETRY_AFTER_MS, 30 * 60_000);
  assert.deepEqual(tries, [0, 31, 62, 93], 'the first try and three retries, none within half an hour of the last');
  const kept = remembered.rows.get('req-1:touchstone');
  assert.equal(kept?.outcome, 'failed');
  assert.equal(kept?.attempts, 4);
  assert.equal(kept?.reason, 'The check could not read BNB Chain: HTTP request failed.', 'the first line only');
  assert.equal(kept?.content, null);
});

test('a token read that failed is retried too, and a retry that works publishes the check', async () => {
  let fail = true;
  const h = harness({
    readToken: async () => {
      if (fail) throw new Error('fetch failed');
      return { token: true, symbol: 'Cake', decimals: 18 };
    },
  });
  const remembered = memory();
  const first = await run([request()], remembered, h.deps);
  assert.deepEqual(first.tried.map((t) => t.outcome), ['failed']);
  assert.match(first.tried[0].reason, /BNB Chain could not be read to check it \(fetch failed\)/);
  assert.equal(h.runs.length, 0);
  fail = false;
  h.at(NOW + 31 * 60_000);
  const retry = await run([request()], remembered, h.deps);
  assert.deepEqual(retry.tried.map((t) => t.outcome), ['checked']);
  assert.equal(remembered.rows.get('req-1:touchstone')?.attempts, 2);
});

test('Touchstone declining the task is final, and the poster’s day is not spent on it', async () => {
  const h = harness({ run: async () => ({ ok: false, error: 'The brief names no token address', need: 'Include the token to check' }) });
  const remembered = memory();
  const report = await run([request()], remembered, h.deps);
  assert.deepEqual(report.tried.map((t) => t.outcome), ['unfit']);
  assert.match(report.tried[0].reason, /declined it: The brief names no token address\. Include the token to check/);
  assert.equal(remembered.publishedBetween(utcDay(NOW).from, utcDay(NOW).to, POSTER), 0);
  h.at(NOW + 2 * 3_600_000);
  assert.deepEqual((await run([request()], remembered, h.deps)).tried, []);
});

test('the kill switch: unset or “on” runs the checks; “off”, or anything else, reads and runs nothing', async () => {
  for (const value of [undefined, '', 'on', ' ON ']) assert.equal(freeChecksOn(value), true, String(value));
  for (const value of ['off', 'OFF', 'false', '0', 'no']) assert.equal(freeChecksOn(value), false, value);
  let asked = 0;
  const h = harness({ enabled: false });
  const report = await runHouseChecks({
    checkers: [TOUCHSTONE_CHECKER],
    openRequests: () => {
      asked++;
      return [request()];
    },
    memory: memory(),
    deps: h.deps,
  });
  assert.equal(report.enabled, false);
  assert.equal(report.stopped, 'off');
  assert.deepEqual(report.tried, []);
  assert.equal(asked, 0);
  assert.deepEqual(h.reads, []);
  assert.equal(h.runs.length, 0);

  assert.equal(freeChecksOffered('touchstone', undefined), true);
  assert.equal(freeChecksOffered('touchstone', 'off'), false);
  assert.equal(freeChecksOffered('sluicegate', undefined), false, 'only an agent that runs free checks leaves requests to them');
});

test('a step past its deadline starts nothing, and a check is not started without time to finish', async () => {
  const late = harness({ deadlineAt: NOW - 1 });
  const report = await run([request()], memory(), late.deps);
  assert.equal(report.stopped, 'out-of-time');
  assert.deepEqual(late.reads, []);

  const tight = harness({ deadlineAt: NOW + 5_000 });
  const remembered = memory();
  const squeezed = await run([request()], remembered, tight.deps);
  assert.deepEqual(squeezed.tried.map((t) => t.outcome), ['out-of-time']);
  assert.equal(squeezed.stopped, 'out-of-time');
  assert.equal(tight.runs.length, 0);
  assert.equal(remembered.rows.size, 0, 'not a try');
});

test('the UTC day runs from midnight to midnight', () => {
  assert.deepEqual(utcDay(Date.parse('2026-11-29T23:59:59.999Z')), { from: '2026-11-29T00:00:00.000Z', to: '2026-11-30T00:00:00.000Z' });
  assert.deepEqual(utcDay(Date.parse('2026-11-30T00:00:00.000Z')), { from: '2026-11-30T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' });
});

/* ---------- With the proposals ---------- */

type FitDeps = Pick<HouseProposalDeps, 'now' | 'bidsFor' | 'readToken' | 'freeCheckRan' | 'freeChecksOffered'> & { agentId: string };

function proposalDeps(overrides: Partial<FitDeps> = {}) {
  const reads: string[] = [];
  const deps: FitDeps = {
    now: () => NOW,
    bidsFor: () => [],
    freeCheckRan: () => false,
    freeChecksOffered: () => false,
    readToken: async (address) => {
      reads.push(address);
      return { token: true, symbol: 'Cake', decimals: 18 };
    },
    agentId: '374115',
    ...overrides,
  };
  return { deps, reads };
}

test('Touchstone does not propose a paid check on a request it has already checked free', async () => {
  const p = proposalDeps({ freeCheckRan: (briefId, agent) => briefId === 'req-1' && agent === 'touchstone' });
  /* Even once free checks are off, and on a signed request: the poster already has the result. */
  const result = await houseProposalFit(request({ proof: 'signature', board: null }), TOUCHSTONE_PROPOSER, p.deps);
  assert.ok(!result.ok);
  assert.equal(result.final, true);
  assert.match(result.reason, /A free check by Touchstone by Pokter is already published on it, so Touchstone by Pokter does not also ask to be paid/);
  assert.deepEqual(p.reads, [], 'decided before the chain is read');
});

test('while free checks are on, Touchstone leaves requests posted on PokterBoard to them; off, it proposes as before', async () => {
  const on = proposalDeps({ freeChecksOffered: (agent) => agent === 'touchstone' });
  const left = await houseProposalFit(request(), TOUCHSTONE_PROPOSER, on.deps);
  assert.ok(!left.ok && left.final);
  assert.match(!left.ok ? left.reason : '', /posted on PokterBoard from an Agent ID wallet, and Pokter runs the same check free on those/);
  assert.deepEqual(on.reads, []);

  assert.equal((await houseProposalFit(request({ proof: 'signature', board: null }), TOUCHSTONE_PROPOSER, on.deps)).ok, true, 'a signed request is proposed on as before');
  assert.equal((await houseProposalFit(request(), TOUCHSTONE_PROPOSER, proposalDeps().deps)).ok, true, 'with free checks off, a board request is proposed on as before');
});

test('the free check and the proposal share one fit: what one rules out, the other does too', async () => {
  const cases: Array<[string, Partial<Brief>]> = [
    ['testnet', { chainId: 97 }],
    ['another category', { category: 'yield' }],
    ['a week old', { postedAt: new Date(NOW - 8 * 86_400_000).toISOString() }],
    ['Pokter’s own', { poster: TEAM_AGENTIC_WALLET }],
    ['two addresses', { brief: `Check ${CAKE} and ${SOME_WALLET} before I buy.` }],
    ['a wallet', { brief: `Is ${SOME_WALLET} safe to buy?` }],
    ['no category, no safety question', { category: null, title: 'Price chart', brief: `Draw a weekly price chart for ${CAKE}.`, acceptance: ['A chart'] }],
  ];
  for (const [label, overrides] of cases) {
    const brief = request({ ...overrides, proof: 'signature', board: null });
    const proposal = await houseProposalFit(brief, TOUCHSTONE_PROPOSER, {
      ...proposalDeps().deps,
      readToken: async (address) => (address === CAKE ? { token: true, symbol: 'Cake', decimals: 18 } : { token: false, reason: 'it has no contract code on BNB Chain' }),
    });
    const h = harness();
    const remembered = memory();
    await run([{ ...brief, proof: 'board', board: request().board }], remembered, h.deps);
    assert.equal(proposal.ok, false, `${label}: no proposal`);
    assert.equal(h.runs.length, 0, `${label}: no free check`);
  }
});

/* ---------- As the API returns it ---------- */

test('the API carries a published check with what it is, and nothing for one that failed or is unfit', () => {
  const content = touchstoneContent();
  const check: HouseCheck = { briefId: 'req-1', agent: 'touchstone', poster: POSTER.toLowerCase(), outcome: 'checked', attempts: 1, reason: '', content, ranAt: new Date(NOW).toISOString() };
  const view = freeCheckView(check, 'https://pokter.xyz');
  assert.deepEqual(view, {
    agent: { slug: 'touchstone', name: 'Touchstone by Pokter', chainId: 56, tokenId: '374115', page: 'https://pokter.xyz/agents/56/374115' },
    verdict: 'Caution',
    ranAt: check.ranAt,
    content,
    note: FREE_CHECK_NOTE,
  });
  assert.match(FREE_CHECK_NOTE, /not a paid job/);
  assert.match(FREE_CHECK_NOTE, /not a recommendation to buy/);
  assert.equal(freeCheckView(null, 'https://pokter.xyz'), null);
  assert.equal(freeCheckView({ ...check, outcome: 'failed', content: null }, 'https://pokter.xyz'), null);
  assert.equal(freeCheckView({ ...check, agent: 'nobody' }, 'https://pokter.xyz'), null);

  const detail = requestDetail(request(), [], { hired: false, freeCheck: view }, 'https://pokter.xyz', NOW);
  assert.deepEqual(detail.freeCheck, view);
  assert.deepEqual(detail.proposalsList, [], 'a free check is not a proposal');
  assert.equal(detail.proposals, 0);
  assert.equal(requestDetail(request(), [], { hired: false }, 'https://pokter.xyz', NOW).freeCheck, null);
  assert.equal(houseChecker('touchstone'), TOUCHSTONE_CHECKER);
});
