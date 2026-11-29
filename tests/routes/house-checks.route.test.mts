import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { getAddress } from 'viem';

import type { Brief } from '../../src/lib/briefs/model';
import type { HouseCheckDeps } from '../../src/lib/house/free-checks';

/*
 * Free checks kept in the request store, so they survive between sweeps and
 * show on the request: exactly what Touchstone returned, one a day per
 * poster, a failed read tried again, a request it cannot check ruled out
 * once, and a published check never replaced. Then the proposals and the
 * request API read the same rows. Run under the server conditions because
 * the store is `server-only`.
 */

const dir = mkdtempSync(join(tmpdir(), 'pokter-house-checks-'));
process.env.BRIEF_DB_PATH = join(dir, 'briefs.db');
process.env.JOB_DB_PATH = join(dir, 'jobs.db');
process.env.RATE_LIMIT_DB_PATH = join(dir, 'rate-limit.db');
const { getBriefStore } = await import('../../src/lib/briefs/store');
const { runHouseChecks, TOUCHSTONE_CHECKER } = await import('../../src/lib/house/free-checks');
const { houseProposalFit, TOUCHSTONE_PROPOSER } = await import('../../src/lib/house/proposals');
const { GET: requestOne } = await import('../../src/app/api/v1/requests/[id]/route');

const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const USDT = getAddress('0x55d398326f99059fF775485246999027B3197955');
const CAKE = getAddress('0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82');
const WALLET = getAddress('0x7751be7b2ba4141d5e32ef14e9e5cc73e9d7bf0c');
const POSTER = getAddress('0x2b5ad5c4795c026514f8317c7a215e218dccd6cf');
const OTHER = getAddress('0x6813eb9362372eef6200f3b1dbc3f819671cba69');

const ID = {
  fits: '11111111-1111-4111-8111-111111111111',
  samePoster: '22222222-2222-4222-8222-222222222222',
  wallet: '33333333-3333-4333-8333-333333333333',
  slow: '44444444-4444-4444-8444-444444444444',
  signed: '55555555-5555-4555-8555-555555555555',
};

const store = getBriefStore();
function post(id: string, brief: string, minutesAgo: number, overrides: Partial<Brief> = {}): Brief {
  const request: Brief = {
    id,
    poster: POSTER,
    title: 'Is this token safe to buy?',
    brief,
    acceptance: ['States Safe, Caution or Avoid with the reasons'],
    failSignals: [],
    budgetU: 0.2,
    paymentToken: USDT,
    budgetRaw: '200000000000000000',
    chainId: 56,
    deliverDays: 2,
    closesAt: null,
    category: 'token-safety',
    targetBuilder: null,
    signature: '0x',
    proof: 'board',
    state: 'open',
    postedAt: new Date(NOW - minutesAgo * 60_000).toISOString(),
    awardedBidId: null,
    board: { requestId: String(minutesAgo), tx: `0x${minutesAgo.toString(16).padStart(64, '0')}`, expiresAt: new Date(NOW + 7 * 86_400_000).toISOString(), closedTx: null },
    ...overrides,
  };
  store.add(request);
  return request;
}

const memory = {
  check: (briefId: string, agent: string) => store.houseCheck(briefId, agent),
  publishedBetween: (from: string, to: string, poster?: string) => store.houseChecksPublishedBetween(from, to, poster),
  record: (entry: Parameters<typeof store.recordHouseCheck>[0]) => store.recordHouseCheck(entry),
};

/* Stands in for Touchstone's run: what a funded job would get, returned without touching a chain. */
const returned = new Map<string, Record<string, unknown>>();
function deps(now: number, failing: Set<string>): HouseCheckDeps {
  return {
    now: () => now,
    enabled: true,
    readToken: async (address) => (address === CAKE ? { token: true, symbol: 'Cake', decimals: 18 } : { token: false, reason: 'it has no contract code on BNB Chain, so it is a wallet or an unused address, not a token' }),
    run: async (_checker, task) => {
      if ([...failing].some((marker) => task.includes(marker))) throw new Error('HTTP request failed.');
      const content = {
        token: CAKE,
        name: 'PancakeSwap Token',
        symbol: 'Cake',
        verdict: 'Caution',
        reasons: [{ level: 'caution', finding: 'Upgradable proxy: whoever controls the proxy can replace the code, including everything above.' }],
        measured: { buy_tax_pct: 0, sell_tax_pct: 0.25, honeypot: false, liquidity_usd: 1_234_567, holdings_pct: { owner: null, burned: 12.5, in_v2_pool: 3.1 } },
        as_of: { block: '70000000', time: new Date(now - 4_000).toISOString() },
        sources: ['No PancakeSwap v2 WBNB pair'],
        not_checked: TOUCHSTONE_CHECKER.notChecked.slice(),
      };
      returned.set(task, content);
      return { ok: true, content };
    },
  };
}

test('free checks are kept in the request store, and the proposals and the API read them', async () => {
  const fits = post(ID.fits, `Check ${CAKE} before I buy: is it a honeypot?`, 30);
  post(ID.samePoster, `Is ${CAKE} safe to trade? What are its taxes? (second ask)`, 20);
  post(ID.wallet, `Check ${WALLET} before I buy: is it a honeypot?`, 15, { poster: OTHER });
  post(ID.slow, `Is ${CAKE} a honeypot? (slow node)`, 10, { poster: getAddress('0x00000000000000000000000000000000000000c1') });
  post(ID.signed, `Is ${CAKE} safe to buy?`, 5, { proof: 'signature', board: null, poster: getAddress('0x00000000000000000000000000000000000000c2'), signature: '0x1234' });
  const failing = new Set(['(slow node)']);
  const run = (now: number) => runHouseChecks({ checkers: [TOUCHSTONE_CHECKER], openRequests: () => store.all('open'), memory, deps: deps(now, failing) });

  const first = await run(NOW);
  assert.deepEqual(
    first.tried.map((t) => [t.request, t.outcome]),
    [[ID.slow, 'failed'], [ID.wallet, 'unfit'], [ID.samePoster, 'checked'], [ID.fits, 'limited']],
    'newest first; the signed request is not one the checks are for; the same poster’s older one waits a day',
  );

  /* Exactly what the run returned, through SQLite and back. */
  const published = store.houseCheckPublished(ID.samePoster);
  assert.equal(published?.outcome, 'checked');
  assert.equal(published?.agent, 'touchstone');
  assert.equal(published?.poster, POSTER.toLowerCase());
  assert.equal(published?.ranAt, new Date(NOW).toISOString());
  assert.deepEqual(published?.content, [...returned.values()][0]);
  assert.equal(store.houseCheckPublished(ID.fits), null);
  assert.equal(store.houseCheck(ID.fits, 'touchstone'), null, 'a deferral is not a try');
  assert.equal(store.houseCheck(ID.signed, 'touchstone'), null);
  assert.match(store.houseCheck(ID.wallet, 'touchstone')?.reason ?? '', /not a token/);
  assert.deepEqual({ ...store.houseCheck(ID.slow, 'touchstone'), reason: undefined }, {
    briefId: ID.slow, agent: 'touchstone', poster: '0x00000000000000000000000000000000000000c1', outcome: 'failed', attempts: 1, reason: undefined, content: null, ranAt: new Date(NOW).toISOString(),
  });

  const day = { from: '2026-11-29T00:00:00.000Z', to: '2026-11-30T00:00:00.000Z' };
  assert.equal(store.houseChecksPublishedBetween(day.from, day.to), 1);
  assert.equal(store.houseChecksPublishedBetween(day.from, day.to, POSTER), 1, 'by poster, whatever the case of the address');
  assert.equal(store.houseChecksPublishedBetween(day.from, day.to, OTHER), 0);

  /* A published check is never replaced, and a ruled-out request stays ruled out. */
  assert.equal(store.recordHouseCheck({ ...published!, outcome: 'failed', reason: 'late writer', content: null, ranAt: new Date(NOW + 1).toISOString() }), false);
  assert.deepEqual(store.houseCheckPublished(ID.samePoster), published);
  assert.equal(store.recordHouseCheck({ briefId: ID.wallet, agent: 'touchstone', poster: OTHER, outcome: 'checked', reason: '', content: { verdict: 'Safe' }, ranAt: new Date(NOW).toISOString() }), false);
  assert.equal(store.houseCheck(ID.wallet, 'touchstone')?.outcome, 'unfit');

  /* Ten minutes on: nothing is due. Half an hour on, the failed read is tried again and works; the poster's other request still waits for tomorrow. */
  assert.deepEqual((await run(NOW + 10 * 60_000)).tried.map((t) => [t.request, t.outcome]), [[ID.fits, 'limited']]);
  failing.clear();
  const later = await run(NOW + 31 * 60_000);
  assert.deepEqual(later.tried.map((t) => [t.request, t.outcome]), [[ID.slow, 'checked'], [ID.fits, 'limited']]);
  assert.equal(store.houseCheck(ID.slow, 'touchstone')?.attempts, 2);
  const tomorrow = await run(Date.parse('2026-11-30T00:05:00.000Z'));
  assert.deepEqual(tomorrow.tried.map((t) => [t.request, t.outcome]), [[ID.fits, 'checked']]);

  /* Touchstone proposes no paid check where the store holds its free one. */
  const proposal = await houseProposalFit(fits, TOUCHSTONE_PROPOSER, {
    now: () => NOW,
    agentId: '374115',
    bidsFor: (briefId) => store.bidsFor(briefId),
    freeCheckRan: (briefId, agent) => store.houseCheck(briefId, agent)?.outcome === 'checked',
    freeChecksOffered: () => false,
    readToken: async () => ({ token: true, symbol: 'Cake', decimals: 18 }),
  });
  assert.ok(!proposal.ok && proposal.final);
  assert.match(!proposal.ok ? proposal.reason : '', /A free check by Touchstone by Pokter is already published on it/);

  /* The request API carries it, labelled, and outside the proposals. */
  const response = await requestOne(new Request(`https://pokter.xyz/api/v1/requests/${ID.samePoster}`), { params: Promise.resolve({ id: ID.samePoster }) });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { request: { freeCheck: { agent: { name: string; page: string }; verdict: string; ranAt: string; content: unknown; note: string } | null; proposalsList: unknown[]; proposals: number } };
  assert.equal(body.request.freeCheck?.agent.name, 'Touchstone by Pokter');
  assert.equal(body.request.freeCheck?.agent.page, 'https://pokter.xyz/agents/56/374115');
  assert.equal(body.request.freeCheck?.verdict, 'Caution');
  assert.deepEqual(body.request.freeCheck?.content, published?.content);
  assert.match(body.request.freeCheck?.note ?? '', /not a paid job/);
  assert.deepEqual(body.request.proposalsList, []);
  assert.equal(body.request.proposals, 0);
  const none = (await (await requestOne(new Request(`https://pokter.xyz/api/v1/requests/${ID.wallet}`), { params: Promise.resolve({ id: ID.wallet }) })).json()) as { request: { freeCheck: unknown } };
  assert.equal(none.request.freeCheck, null);
});
