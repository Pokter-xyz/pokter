import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, recoverMessageAddress, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { bidMessage, parseBidContent, staleProposal, type Brief } from '../src/lib/briefs/model';
import { proposalPriceProblem, type ProposalQuote } from '../src/lib/briefs/proposal-price';
import { HOUSE_AGENT_WALLETS, HOUSE_MAINNET_AGENT_IDS } from '../src/lib/house/wallets';
import {
  HOUSE_PROPOSAL_MAX_ATTEMPTS,
  HOUSE_PROPOSAL_RETRY_AFTER_MS,
  HOUSE_PROPOSALS_PER_RUN,
  houseProposalFit,
  proposeFromHouse,
  runHouseProposals,
  TOUCHSTONE_PROPOSER,
  type HouseBidBody,
  type HouseProposalAttempt,
  type HouseProposalDeps,
  type HouseProposalMemory,
  type HouseProposer,
} from '../src/lib/house/proposals';

/*
 * Touchstone proposes on an open request only when it can do the work:
 * a token-safety request on BNB Chain naming one token it can check, not
 * a custom request for someone else, not Pokter's own, not a week old, and
 * not one it has already answered. Its price is the one it signs, its note
 * says Pokter runs it, and what it signs is exactly what the proposal route
 * rebuilds and checks.
 */

const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const USDT = getAddress('0x55d398326f99059fF775485246999027B3197955');
const CAKE = getAddress('0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82');
const WBNB = getAddress('0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c');
const SOME_WALLET = getAddress('0x7751be7b2ba4141d5e32ef14e9e5cc73e9d7bf0c');
const POSTER = getAddress('0x2b5ad5c4795c026514f8317c7a215e218dccd6cf');
const OTHER_BUILDER = getAddress('0x6813eb9362372eef6200f3b1dbc3f819671cba69');
const TEAM_AGENTIC_WALLET = getAddress('0x564cbb1c360Af36681591F47AF469913B6364431');

/* A throwaway key standing in for Touchstone's, which exists only in production. */
const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const proposer: HouseProposer = { ...TOUCHSTONE_PROPOSER, wallet: account.address };

function request(overrides: Partial<Brief> = {}): Brief {
  return {
    id: 'req-1',
    poster: POSTER,
    title: 'Is this token safe to buy?',
    brief: `Check the BNB Chain token ${CAKE} before I buy: is it a honeypot, and what are its taxes?`,
    acceptance: ['States Safe, Caution or Avoid with the reasons'],
    failSignals: ['A verdict without sources'],
    budgetU: 0.2,
    paymentToken: USDT,
    budgetRaw: '200000000000000000',
    chainId: 56,
    deliverDays: 3,
    closesAt: null,
    category: 'token-safety',
    targetBuilder: null,
    signature: '0x',
    proof: 'signature',
    state: 'open',
    postedAt: new Date(NOW - 3_600_000).toISOString(),
    awardedBidId: null,
    board: null,
    ...overrides,
  };
}

function quote(priceRaw = '50000000000000000', priceU = 0.05): ProposalQuote {
  return {
    briefId: 'req-1',
    agentChainId: 56,
    agentTokenId: '374115',
    priceRaw,
    priceU,
    currency: USDT,
    signer: account.address,
    negotiationHash: '0xabc',
    quotedAt: new Date(NOW - 2_000).toISOString(),
    expiresAt: new Date(NOW + 900_000).toISOString(),
  };
}

function harness(overrides: Partial<HouseProposalDeps> = {}) {
  const signed: string[] = [];
  const submitted: HouseBidBody[] = [];
  const asked: string[] = [];
  const reads: string[] = [];
  const deps: HouseProposalDeps = {
    now: () => NOW,
    signer: () => ({
      address: account.address,
      signMessage: async ({ message }) => {
        signed.push(String(message));
        return account.signMessage({ message });
      },
    }),
    agentId: () => '374115',
    bidsFor: () => [],
    freeCheckRan: () => false,
    freeChecksOffered: () => false,
    readToken: async (address) => {
      reads.push(address);
      return [CAKE, WBNB].includes(address) ? { token: true, symbol: address === CAKE ? 'Cake' : 'WBNB', decimals: 18 } : { token: false, reason: 'it has no contract code on BNB Chain, so it is a wallet or an unused address, not a token' };
    },
    askQuote: async (brief, agentChainId, agentTokenId) => {
      asked.push(`${brief.id}:${agentChainId}:${agentTokenId}`);
      return { ok: true, quote: { ...quote(), briefId: brief.id }, label: '0.05 USDT' };
    },
    submit: async (_briefId, body) => {
      submitted.push(body);
      return { status: 201, bidId: `bid-${submitted.length}`, error: null };
    },
    ...overrides,
  };
  return { deps, signed, submitted, asked, reads };
}

const fit = (brief: Brief, deps: HouseProposalDeps = harness().deps) => houseProposalFit(brief, proposer, { ...deps, agentId: '374115' });

test('Touchstone is Pokter’s registration 56/374115, owned by its published wallet', () => {
  assert.equal(TOUCHSTONE_PROPOSER.agentId, '374115');
  assert.equal(HOUSE_MAINNET_AGENT_IDS.touchstone, '374115');
  assert.equal(TOUCHSTONE_PROPOSER.chainId, 56);
  assert.equal(TOUCHSTONE_PROPOSER.wallet, getAddress(HOUSE_AGENT_WALLETS.touchstone));
  assert.equal(TOUCHSTONE_PROPOSER.wallet, '0x071044a5A92F6C90cf9D08D5059921da734D19e7');
});

test('a token-safety request on BNB Chain naming one token fits, and names the token it would check', async () => {
  const result = await fit(request());
  assert.deepEqual(result, { ok: true, subject: `Cake (${CAKE})` });
});

test('a request on another chain does not fit, and the chain is never read for it', async () => {
  const h = harness();
  const result = await fit(request({ chainId: 97 }), h.deps);
  assert.equal(result.ok, false);
  assert.ok(!result.ok && result.final);
  assert.match(!result.ok ? result.reason : '', /chain 97.*mainnet only/);
  assert.deepEqual(h.reads, [], 'every cheaper rule is decided before the chain is read');
});

test('a request in another category does not fit; one with no category is read for what it asks', async () => {
  const yieldRequest = await fit(request({ category: 'yield' }));
  assert.ok(!yieldRequest.ok && yieldRequest.final);
  assert.match(!yieldRequest.ok ? yieldRequest.reason : '', /Yield/);
  const somethingElse = await fit(request({ category: 'none' }));
  assert.equal(somethingElse.ok, false, '“Something else” is a category, and not this one');

  assert.equal((await fit(request({ category: null }))).ok, true, 'it asks whether a token is safe to buy');
  const chart = await fit(request({ category: null, title: 'Price chart', brief: `Draw me a weekly price chart for ${CAKE}.`, acceptance: ['A chart covering the last 12 weeks'], failSignals: [] }));
  assert.ok(!chart.ok && chart.final);
  assert.match(!chart.ok ? chart.reason : '', /does not ask whether a token is safe/);
});

test('an address that is not a token does not fit: a wallet is skipped', async () => {
  const result = await fit(request({ brief: `Check ${SOME_WALLET} before I buy: is it a honeypot?` }));
  assert.ok(!result.ok && result.final);
  assert.match(!result.ok ? result.reason : '', /is not a token Touchstone can check: it has no contract code/);
});

test('an address only in the title does not fit: Touchstone is hired with the brief, not the title', async () => {
  const h = harness();
  const result = await fit(request({ title: `Is ${CAKE} safe?`, brief: 'Is the token in the title safe to buy? What are its taxes?' }), h.deps);
  assert.ok(!result.ok && result.final);
  assert.match(!result.ok ? result.reason : '', /names no token address/);
  assert.deepEqual(h.reads, []);
});

test('a custom request for another builder does not fit; one addressed to Touchstone’s owner does', async () => {
  const other = await fit(request({ targetBuilder: OTHER_BUILDER }));
  assert.ok(!other.ok && other.final);
  assert.match(!other.ok ? other.reason : '', /addressed to another builder/);
  assert.equal((await fit(request({ targetBuilder: proposer.wallet }))).ok, true);
});

test('a request Touchstone already proposed on does not fit, by its registration or by its wallet', async () => {
  const byAgent = harness({ bidsFor: () => [{ agentChainId: 56, agentTokenId: '374115', bidder: OTHER_BUILDER }] });
  const result = await fit(request(), byAgent.deps);
  assert.ok(!result.ok && result.final);
  assert.match(!result.ok ? result.reason : '', /already has a proposal/);
  const byWallet = harness({ bidsFor: () => [{ agentChainId: 97, agentTokenId: '12', bidder: proposer.wallet }] });
  assert.equal((await fit(request(), byWallet.deps)).ok, false);
  const someoneElse = harness({ bidsFor: () => [{ agentChainId: 56, agentTokenId: '99', bidder: OTHER_BUILDER }] });
  assert.equal((await fit(request(), someoneElse.deps)).ok, true, 'another agent’s proposal is no reason to stay quiet');
});

test('a request more than 7 days old does not fit', async () => {
  const old = await fit(request({ postedAt: new Date(NOW - 8 * 86_400_000).toISOString() }));
  assert.ok(!old.ok && old.final);
  assert.match(!old.ok ? old.reason : '', /more than 7 days ago/);
  assert.equal((await fit(request({ postedAt: new Date(NOW - 6 * 86_400_000).toISOString() }))).ok, true);
});

test('a closed request, Pokter’s own request, or one naming several addresses does not fit', async () => {
  assert.equal((await fit(request({ state: 'awarded' }))).ok, false);
  assert.equal((await fit(request({ closesAt: new Date(NOW - 60_000).toISOString() }))).ok, false);
  const own = await fit(request({ poster: TEAM_AGENTIC_WALLET }));
  assert.ok(!own.ok && own.final);
  assert.match(!own.ok ? own.reason : '', /Pokter’s own wallets/);
  const two = await fit(request({ brief: `Check ${CAKE} and ${WBNB} before I buy.` }));
  assert.ok(!two.ok && two.final);
  assert.match(!two.ok ? two.reason : '', /names 2 addresses.*one token per hire/);
});

test('a chain that cannot be read is a reason to try later, not to give up', async () => {
  const h = harness({
    readToken: async () => {
      throw new Error('HTTP request failed');
    },
  });
  const result = await fit(request(), h.deps);
  assert.ok(!result.ok);
  assert.equal(!result.ok && result.final, false);
});

test('the proposal signs exactly the message the route rebuilds, at the signed price, in the request’s token', async () => {
  const h = harness();
  const brief = request();
  const outcome = await proposeFromHouse(brief, proposer, h.deps);
  assert.equal(outcome.kind, 'placed');
  assert.deepEqual(h.asked, ['req-1:56:374115'], 'its own signed price for this request, as its registration');
  assert.equal(h.submitted.length, 1);
  const body = h.submitted[0];
  assert.equal(body.bidder, account.address);
  assert.equal(body.placedAt, new Date(NOW).toISOString());

  /* What the bids route does with the body: parse it against the request, rebuild the message, verify. */
  const parsed = parseBidContent(body.content, brief);
  assert.ok(parsed.ok);
  const rebuilt = bidMessage({ ...parsed.content, chainId: brief.chainId, briefId: brief.id, bidder: body.bidder, placedAt: body.placedAt });
  assert.deepEqual(h.signed, [rebuilt], 'the key signed the route’s own message and nothing else');
  assert.equal(await recoverMessageAddress({ message: rebuilt, signature: body.signature as Hex }), account.address);
  assert.equal(staleProposal(body.placedAt, NOW, null), null);
  assert.equal(proposalPriceProblem(parsed.content, quote(), body.placedAt, { price: '0.05 USDT', signed: '0.05 USDT' }), null, 'no lower and no higher than it signed');

  assert.equal(parsed.content.priceRaw, '50000000000000000');
  assert.equal(parsed.content.paymentToken, USDT);
  assert.equal(parsed.content.deliverDays, 1, 'one day, inside the three the request allows');
  assert.equal(parsed.content.agentChainId, 56);
  assert.equal(parsed.content.agentTokenId, '374115');
  assert.match(parsed.content.note, /^Touchstone is run by Pokter: it is one of Pokter’s own agents/);
  assert.match(parsed.content.note, new RegExp(`It would check Cake \\(${CAKE}\\) on BNB Chain`));
  assert.match(parsed.content.note, /Not checked: The full holder list .*Liquidity on PancakeSwap v3 and other venues\. Whether the project behind the token is any good\./);
  assert.ok(parsed.content.note.length <= 1200, 'the whole note is signed, never cut short by the route');
  assert.equal(body.content.note, parsed.content.note);
});

test('a signed price above the budget is not proposed, and nothing is signed', async () => {
  const h = harness({ askQuote: async () => ({ ok: true, quote: quote('500000000000000000', 0.5), label: '0.5 USDT' }) });
  const outcome = await proposeFromHouse(request(), proposer, h.deps);
  assert.equal(outcome.kind, 'skipped');
  assert.match(outcome.reason, /signs 0\.5 USDT for it, above its budget of 0\.2 USDT/);
  assert.deepEqual(h.signed, []);
  assert.deepEqual(h.submitted, []);
});

test('a refused quote is skipped for now, with its reason, and nothing is signed', async () => {
  const h = harness({ askQuote: async () => ({ ok: false, status: 422, error: 'Touchstone by Pokter declined to price this request: “The brief names no token address”' }) });
  const outcome = await proposeFromHouse(request(), proposer, h.deps);
  assert.equal(outcome.kind, 'deferred');
  assert.match(outcome.reason, /did not price it: .*declined/);
  assert.deepEqual(h.signed, []);
  assert.deepEqual(h.submitted, []);
});

test('with no key configured here, nothing is read, asked or sent', async () => {
  const h = harness({ signer: () => null });
  const outcome = await proposeFromHouse(request(), proposer, h.deps);
  assert.equal(outcome.kind, 'unconfigured');
  assert.match(outcome.reason, /no key configured here/);
  assert.deepEqual(h.reads, []);
  assert.deepEqual(h.asked, []);
  assert.deepEqual(h.submitted, []);
});

test('a key that is not the published wallet’s proposes nothing', async () => {
  const h = harness();
  const outcome = await proposeFromHouse(request(), TOUCHSTONE_PROPOSER, h.deps);
  assert.equal(outcome.kind, 'unconfigured');
  assert.match(outcome.reason, /not as its published wallet/);
  assert.deepEqual(h.asked, []);
});

test('a refusal from the proposal route is kept with its reason, to try again later', async () => {
  const h = harness({ submit: async () => ({ status: 503, bidId: null, error: 'The registry did not answer for that agent.' }) });
  const outcome = await proposeFromHouse(request(), proposer, h.deps);
  assert.equal(outcome.kind, 'deferred');
  assert.match(outcome.reason, /HTTP 503.*registry did not answer/);
});

test('too little time left: no price is asked for', async () => {
  const h = harness({ deadlineAt: NOW + 10_000 });
  const outcome = await proposeFromHouse(request(), proposer, h.deps);
  assert.equal(outcome.kind, 'out-of-time');
  assert.deepEqual(h.asked, []);
});

/* ---------- The sweep step ---------- */

function memory(): HouseProposalMemory & { rows: Map<string, HouseProposalAttempt> } {
  const rows = new Map<string, HouseProposalAttempt>();
  return {
    rows,
    attempt: (briefId, agent) => rows.get(`${briefId}:${agent}`) ?? null,
    record: (briefId, agent, outcome, reason, at) => {
      const key = `${briefId}:${agent}`;
      rows.set(key, { outcome, reason, lastAt: at, attempts: (rows.get(key)?.attempts ?? 0) + 1 });
    },
  };
}

test('at most three proposals a run, newest first; the rest wait for the next run', async () => {
  const requests = Array.from({ length: 5 }, (_, i) => request({ id: `req-${i}`, postedAt: new Date(NOW - (i + 1) * 60_000).toISOString() }));
  const h = harness();
  const remembered = memory();
  const report = await runHouseProposals({ proposers: [proposer], openRequests: () => requests, memory: remembered, deps: h.deps });
  assert.equal(HOUSE_PROPOSALS_PER_RUN, 3);
  assert.equal(report.placed, 3);
  assert.deepEqual(report.tried.map((t) => t.request), ['req-0', 'req-1', 'req-2']);
  assert.equal(report.waiting, 2);
  assert.equal(report.stopped, 'proposal-limit');

  const next = await runHouseProposals({ proposers: [proposer], openRequests: () => requests, memory: remembered, deps: h.deps });
  assert.deepEqual(next.tried.map((t) => t.request), ['req-3', 'req-4'], 'placed ones are not proposed on twice');
});

test('a request ruled out is not looked at again', async () => {
  const h = harness();
  const remembered = memory();
  const wallet = request({ id: 'wallet', brief: `Check ${SOME_WALLET} before I buy.` });
  const first = await runHouseProposals({ proposers: [proposer], openRequests: () => [wallet], memory: remembered, deps: h.deps });
  assert.deepEqual(first.tried.map((t) => t.outcome), ['skipped']);
  const later = harness({ now: () => NOW + 2 * 86_400_000 });
  const second = await runHouseProposals({ proposers: [proposer], openRequests: () => [wallet], memory: remembered, deps: later.deps });
  assert.deepEqual(second.tried, []);
  assert.deepEqual(later.reads, [], 'the chain is not read again for it');
});

test('a refused quote is asked again at most twice, an hour apart', async () => {
  const remembered = memory();
  let clock = NOW;
  const h = harness({ now: () => clock, askQuote: async () => ({ ok: false, status: 504, error: 'The agent did not answer in time.' }) });
  const run = () => runHouseProposals({ proposers: [proposer], openRequests: () => [request()], memory: remembered, deps: h.deps });
  const tries: number[] = [];
  for (const minutes of [0, 10, 61, 70, 122, 183, 300]) {
    clock = NOW + minutes * 60_000;
    if ((await run()).tried.length > 0) tries.push(minutes);
  }
  assert.equal(HOUSE_PROPOSAL_MAX_ATTEMPTS, 3);
  assert.equal(HOUSE_PROPOSAL_RETRY_AFTER_MS, 60 * 60_000);
  assert.deepEqual(tries, [0, 61, 122], 'the first try and two retries, none within the hour');
  assert.equal(remembered.rows.get('req-1:touchstone')?.attempts, 3);
});

test('with no key here the step proposes nothing, says so, and remembers nothing', async () => {
  const h = harness({ signer: () => null });
  const remembered = memory();
  const report = await runHouseProposals({ proposers: [proposer], openRequests: () => [request()], memory: remembered, deps: h.deps });
  assert.deepEqual(report.tried, []);
  assert.deepEqual(report.notConfigured, [{ agent: 'touchstone', reason: 'Touchstone by Pokter has no key configured here.' }]);
  assert.equal(remembered.rows.size, 0);
});

test('a step started past its deadline starts nothing', async () => {
  const h = harness({ deadlineAt: NOW - 1 });
  const report = await runHouseProposals({ proposers: [proposer], openRequests: () => [request()], memory: memory(), deps: h.deps });
  assert.equal(report.stopped, 'out-of-time');
  assert.deepEqual(report.tried, []);
  assert.deepEqual(h.asked, []);
});

test('requests on other chains or past a week are not even looked at', async () => {
  const h = harness();
  const remembered = memory();
  const report = await runHouseProposals({
    proposers: [proposer],
    openRequests: () => [request({ id: 'testnet', chainId: 97 }), request({ id: 'old', postedAt: new Date(NOW - 9 * 86_400_000).toISOString() })],
    memory: remembered,
    deps: h.deps,
  });
  assert.deepEqual(report.tried, []);
  assert.equal(remembered.rows.size, 0);
});
