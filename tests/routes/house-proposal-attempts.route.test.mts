import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import type { Brief } from '../../src/lib/briefs/model';
import type { HouseProposalDeps, HouseProposer } from '../../src/lib/house/proposals';

/*
 * What a house agent made of each request, kept in the request store so it
 * survives between sweeps: a request it proposed on or ruled out is not
 * looked at again, and one whose price could not be had is asked about a
 * few times, an hour apart. Run under the server conditions because the
 * store is `server-only`.
 */

const dir = mkdtempSync(join(tmpdir(), 'pokter-house-proposals-'));
process.env.BRIEF_DB_PATH = join(dir, 'briefs.db');
const { getBriefStore } = await import('../../src/lib/briefs/store');
const { runHouseProposals, TOUCHSTONE_PROPOSER } = await import('../../src/lib/house/proposals');

const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const USDT = getAddress('0x55d398326f99059fF775485246999027B3197955');
const CAKE = getAddress('0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82');
const WALLET = getAddress('0x7751be7b2ba4141d5e32ef14e9e5cc73e9d7bf0c');
const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const proposer: HouseProposer = { ...TOUCHSTONE_PROPOSER, wallet: account.address };

const store = getBriefStore();
function post(id: string, brief: string, minutesAgo: number): Brief {
  const request: Brief = {
    id,
    poster: getAddress('0x2b5ad5c4795c026514f8317c7a215e218dccd6cf'),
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
    proof: 'signature',
    state: 'open',
    postedAt: new Date(NOW - minutesAgo * 60_000).toISOString(),
    awardedBidId: null,
    board: null,
  };
  store.add(request);
  return request;
}

const memory = {
  attempt: (briefId: string, agent: string) => store.houseProposalAttempt(briefId, agent),
  record: (briefId: string, agent: string, outcome: 'placed' | 'skipped' | 'deferred', reason: string, at: string) => store.recordHouseProposalAttempt(briefId, agent, outcome, reason, at),
};

function deps(now: number, quoteOk: (briefId: string) => boolean): HouseProposalDeps {
  return {
    now: () => now,
    signer: () => account,
    agentId: () => '374115',
    bidsFor: (briefId) => store.bidsFor(briefId),
    freeCheckRan: () => false,
    freeChecksOffered: () => false,
    readToken: async (address) => (address === CAKE ? { token: true, symbol: 'Cake', decimals: 18 } : { token: false, reason: 'it has no contract code on BNB Chain' }),
    askQuote: async (brief) =>
      quoteOk(brief.id)
        ? {
            ok: true,
            label: '0.05 USDT',
            quote: { briefId: brief.id, agentChainId: 56, agentTokenId: '374115', priceRaw: '50000000000000000', priceU: 0.05, currency: USDT, signer: account.address, negotiationHash: '0x1', quotedAt: new Date(now).toISOString(), expiresAt: null },
          }
        : { ok: false, status: 504, error: 'The agent did not answer in time.' },
    /* Stands in for the route, which stores the proposal it accepts. */
    submit: async (briefId, body) => {
      const id = `bid-${briefId}`;
      store.placeBid({ ...body.content, priceRaw: '50000000000000000', paymentToken: USDT, id, briefId, bidder: body.bidder, signature: body.signature, placedAt: body.placedAt });
      return { status: 201, bidId: id, error: null };
    },
  };
}

test('what each request came to is kept in the store, and decides the next run', async () => {
  post('fits', `Check ${CAKE} before I buy: is it a honeypot?`, 30);
  post('wallet', `Check ${WALLET} before I buy: is it a honeypot?`, 20);
  post('slow', `Is ${CAKE} a honeypot? What are its taxes?`, 10);
  const run = (now: number) => runHouseProposals({ proposers: [proposer], openRequests: () => store.all('open'), memory, deps: deps(now, (id) => id !== 'slow') });

  const first = await run(NOW);
  assert.deepEqual(first.tried.map((t) => [t.request, t.outcome]), [['slow', 'deferred'], ['wallet', 'skipped'], ['fits', 'placed']], 'newest first');
  assert.equal(store.houseProposalAttempt('fits', 'touchstone')?.outcome, 'placed');
  assert.equal(store.houseProposalAttempt('wallet', 'touchstone')?.outcome, 'skipped');
  assert.match(store.houseProposalAttempt('wallet', 'touchstone')?.reason ?? '', /not a token/);
  assert.deepEqual(
    { ...store.houseProposalAttempt('slow', 'touchstone'), reason: undefined },
    { outcome: 'deferred', attempts: 1, lastAt: new Date(NOW).toISOString(), reason: undefined },
  );
  assert.equal(store.bidFor('fits', 56, '374115')?.bidder, account.address.toLowerCase());

  assert.deepEqual((await run(NOW + 10 * 60_000)).tried, [], 'ten minutes on, nothing is asked again');
  const hourLater = await run(NOW + 61 * 60_000);
  assert.deepEqual(hourLater.tried.map((t) => [t.request, t.outcome]), [['slow', 'deferred']], 'only the one whose price could not be had, an hour on');
  assert.equal(store.houseProposalAttempt('slow', 'touchstone')?.attempts, 2);
  assert.equal(store.houseProposalAttempt('nothing', 'touchstone'), null);
});
