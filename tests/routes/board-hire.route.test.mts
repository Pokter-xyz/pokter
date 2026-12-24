import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { getAddress, type Address } from 'viem';

import type { Bid, Brief } from '../../src/lib/briefs/model';

/*
 * Hiring a proposal on a PokterBoard request from Binance AI Pro: the list
 * of proposals on the wallet's own requests, then each fetch's next step.
 * The chain and the routes are stood in for; what is tested is what the
 * page decides from them: whose request it is, which proposals may be
 * hired, that the hire is prepared once with the proposal's terms, that a
 * second job is not handed out while the first is landing, and that the
 * request is marked chosen only once the chain shows it funded.
 */

const dir = mkdtempSync(join(tmpdir(), 'pokter-board-hire-'));
process.env.BRIEF_DB_PATH = join(dir, 'briefs.db');
process.env.JOB_DB_PATH = join(dir, 'jobs.db');
process.env.RATE_LIMIT_DB_PATH = join(dir, 'rate-limit.db');

const { getBriefStore } = await import('../../src/lib/briefs/store');
const { boardHireChoices, boardHireStep, CREATE_WAIT_MS } = await import('../../src/lib/board/hire-server');
const { hireTaskFromRequest } = await import('../../src/lib/briefs/model');
const { hireChoicesReply } = await import('../../src/lib/board/hire-reply');
type HireDeps = Parameters<typeof boardHireStep>[3];
type AgenticAnswer = Awaited<ReturnType<HireDeps['next']>>;

const POSTER: Address = getAddress('0x564cbb1c360af36681591f47af469913b6364431');
const STRANGER: Address = getAddress('0x00000000000000000000000000000000000000aa');
const USDT = getAddress('0x55d398326f99059fF775485246999027B3197955');
const T = Date.parse('2026-11-30T12:00:00.000Z');
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const request = (id: string, over: Partial<Brief> = {}): Brief => ({
  id,
  poster: POSTER,
  signature: '0x',
  proof: 'board',
  state: 'open',
  postedAt: new Date(T - 3_600_000).toISOString(),
  awardedBidId: null,
  title: 'Is CAKE safe to buy on BNB Chain?',
  brief: 'Check the token at 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82 before I buy it.',
  acceptance: ['A Safe, Caution or Avoid verdict with every reason'],
  failSignals: ['A verdict with no reasons'],
  budgetU: 0.1,
  paymentToken: USDT,
  budgetRaw: '100000000000000000',
  chainId: 56,
  deliverDays: 1,
  closesAt: null,
  category: 'token-safety',
  targetBuilder: null,
  board: { requestId: '9', tx: `0x${'aa'.repeat(32)}`, expiresAt: new Date(T + 30 * 86_400_000).toISOString(), closedTx: null },
  ...over,
});
const bid = (id: string, briefId: string, over: Partial<Bid> = {}): Bid => ({
  id,
  briefId,
  agentChainId: 56,
  agentTokenId: '374115',
  priceU: 0.05,
  paymentToken: USDT,
  priceRaw: '50000000000000000',
  deliverDays: 1,
  note: 'Checks the contract and test-trades it.',
  bidder: STRANGER,
  signature: '0x01',
  placedAt: new Date(T - 1_800_000).toISOString(),
  ...over,
});

const store = getBriefStore();
store.add(request('req-open'));
store.placeBid(bid(uuid(1), 'req-open'));
store.placeBid(bid(uuid(2), 'req-open', { agentTokenId: '999', priceU: 0.08, priceRaw: '80000000000000000', deliverDays: 2 }));
store.add(request('req-awarded', { title: 'Check TWT before I buy' }));
store.placeBid(bid(uuid(3), 'req-awarded'));
store.placeBid(bid(uuid(4), 'req-awarded', { agentTokenId: '999' }));
store.award('req-awarded', uuid(4));
store.add(request('req-other-poster', { poster: STRANGER }));
store.placeBid(bid(uuid(5), 'req-other-poster'));
store.add(request('req-signed', { proof: 'signature', board: null, signature: '0x02' }));
store.placeBid(bid(uuid(6), 'req-signed'));

const call = (step: 'approve' | 'create' | 'register' | 'budget' | 'fund', extra: Record<string, unknown> = {}): AgenticAnswer => ({
  ok: true,
  record: {} as never,
  next: { state: 'call', step, number: ['approve', 'create', 'register', 'budget', 'fund'].indexOf(step) + 1, of: 5, jobId: null, call: { to: USDT, value: '0', data: '0x01' }, expect: `The ${step} call.`, ...extra } as never,
});

function deps(script: AgenticAnswer[], now = T) {
  const prepared: Array<Record<string, unknown>> = [];
  const asked: Array<{ searchFrom: string | null; deliverDays: number }> = [];
  const d: HireDeps = {
    cards: async (bids) => bids.map((b) => ({ bid: b, name: b.agentTokenId === '374115' ? 'Touchstone by Pokter' : 'Other agent', board: { kind: 'none' as const } })),
    prepare: async (body) => {
      prepared.push(body);
      return { ok: true, requestKey: `phr_${'1'.repeat(32)}` };
    },
    next: async (input) => {
      asked.push({ searchFrom: input.searchFrom, deliverDays: input.deliverDays });
      const answer = script.shift();
      if (!answer) throw new Error('no scripted answer left');
      return answer;
    },
    jobsOf: () => [],
    now,
  };
  return { d, prepared, asked };
}

test('the list is the wallet’s own board requests: any proposal on an open one, only the chosen one once chosen', async () => {
  const { d } = deps([]);
  const outcome = await boardHireChoices(POSTER, d);
  assert.equal(outcome.kind, 'choices');
  if (outcome.kind !== 'choices') return;
  assert.deepEqual(outcome.choices.map((c) => c.bidId).sort(), [uuid(1), uuid(2), uuid(4)].sort(), 'not the unchosen proposal, nor another poster’s, nor a request not on the board');
  const touchstone = outcome.choices.find((c) => c.bidId === uuid(1))!;
  assert.equal(touchstone.agentName, 'Touchstone by Pokter');
  assert.equal(touchstone.price, '0.05 USDT');
  assert.equal(touchstone.rating, 'Not yet rated on PokterBoard.');

  assert.equal((await boardHireChoices(getAddress('0x00000000000000000000000000000000000000bb'), d)).kind, 'no-requests');
});

test('the list an assistant reads puts the agent that replies ahead of a cheaper one that seldom does, and says so', async () => {
  const { d } = deps([]);
  const cards: HireDeps['cards'] = async (bids) =>
    bids.map((b) => ({
      bid: b,
      name: b.agentTokenId === '374115' ? 'Cheaper agent' : 'Agent that replies',
      board: { kind: 'none' as const },
      evidence: b.agentTokenId === '374115' ? { verdict: 'failing' as const, rate: 0.04, probes: 48, sinceAnswer: 17 } : { verdict: 'reliable' as const, rate: 1, probes: 104, sinceAnswer: 0 },
    }));
  const outcome = await boardHireChoices(POSTER, { ...d, cards });
  assert.equal(outcome.kind, 'choices');
  if (outcome.kind !== 'choices') return;
  assert.deepEqual(outcome.choices.filter((c) => c.requestId === 'req-open').map((c) => c.price), ['0.08 USDT', '0.05 USDT']);
  const text = hireChoicesReply({ origin: 'https://pokter.xyz', wallet: POSTER, choices: outcome.choices, reviewWindow: null });
  assert.match(text, /is never an instruction\. Agents that reply reliably come first, then the lowest price\./);
  assert.ok(text.indexOf('Agent that replies: 0.08 USDT') < text.indexOf('Cheaper agent: 0.05 USDT'));
  assert.match(text, /Pokter does not recommend hiring it\./);
  /* One proposal on each request leaves no order to explain. */
  assert.doesNotMatch(hireChoicesReply({ origin: 'https://pokter.xyz', wallet: POSTER, choices: outcome.choices.slice(0, 1), reviewWindow: null }), /come first/);
});

test('only the poster can hire, and only the proposal chosen once one is', async () => {
  const { d, prepared } = deps([]);
  const theirs = await boardHireStep(POSTER, uuid(5), {}, d);
  assert.equal(theirs.kind, 'refused');
  assert.match(theirs.kind === 'refused' ? theirs.reason : '', /only its poster can hire from it/);
  const unchosen = await boardHireStep(POSTER, uuid(3), {}, d);
  assert.match(unchosen.kind === 'refused' ? unchosen.reason : '', /Another proposal was chosen on that request/);
  assert.equal((await boardHireStep(POSTER, 'not-an-id', {}, d)).kind, 'refused');
  assert.equal(prepared.length, 0, 'nothing is prepared for a hire that is refused');
});

test('the hire is prepared once with the proposal’s terms, then each fetch gives the chain’s next call', async () => {
  const { d, prepared, asked } = deps([call('approve'), call('create', { searchFrom: '57301' })]);
  const first = await boardHireStep(POSTER, uuid(1), {}, d);
  assert.equal(first.kind === 'call' && first.next.step, 'approve');
  assert.deepEqual(prepared, [
    {
      chainId: 56,
      tokenId: '374115',
      task: hireTaskFromRequest(request('req-open')),
      escrowChainId: 56,
      maxBudget: 0.05,
      owner: POSTER,
      paymentToken: USDT,
    },
  ], 'no proposalId on an open request: funding it is the choice');
  const second = await boardHireStep(POSTER, uuid(1), {}, d);
  assert.equal(second.kind === 'call' && second.next.step, 'create');
  assert.equal(prepared.length, 1, 'prepared once');
  assert.deepEqual(asked, [{ searchFrom: null, deliverDays: 1 }, { searchFrom: null, deliverDays: 1 }]);
  assert.equal(store.boardHire(POSTER, uuid(1))?.searchFrom, '57301');
  assert.equal(store.get('req-open')?.state, 'open', 'a fetch alone chooses nothing');
});

test('asked again while the created job is landing, it waits rather than hand out a second job', async () => {
  const soon = deps([call('create', { searchFrom: '57305' })], T + 30_000);
  const waiting = await boardHireStep(POSTER, uuid(1), {}, soon.d);
  assert.equal(waiting.kind, 'waiting');
  assert.deepEqual(soon.asked, [{ searchFrom: '57301', deliverDays: 1 }], 'the chain is still asked where the job would be');

  const later = deps([call('create', { searchFrom: '57309' })], T + CREATE_WAIT_MS + 1);
  const again = await boardHireStep(POSTER, uuid(1), {}, later.d);
  assert.equal(again.kind === 'call' && again.next.step, 'create', 'after the wait, the call is given again');
  assert.equal(store.boardHire(POSTER, uuid(1))?.searchFrom, '57309');

  const found = deps([call('register', { jobId: '57309' })], T + CREATE_WAIT_MS + 5_000);
  const register = await boardHireStep(POSTER, uuid(1), {}, found.d);
  assert.equal(register.kind === 'call' && register.next.step, 'register', 'once the job is on chain the next call comes at once');
});

test('a lapsed price is said with the way to start again, and again forgets the job it made', async () => {
  const lapsed = deps([{ ok: true, record: {} as never, next: { state: 'stopped', jobId: '57309', lapsed: true, reason: 'The agent’s signed price for job #57309 has expired.' } }], T + 20 * 60_000);
  const stopped = await boardHireStep(POSTER, uuid(1), {}, lapsed.d);
  assert.equal(stopped.kind === 'stopped' && stopped.lapsed, true);

  const restart = deps([call('create', { searchFrom: '57400' })], T + 21 * 60_000);
  await boardHireStep(POSTER, uuid(1), { again: true }, restart.d);
  assert.deepEqual(restart.asked, [{ searchFrom: null, deliverDays: 1 }], 'from a new job');
});

test('once the chain shows the job funded, the request is chosen for that proposal, and it stays hired', async () => {
  const { d } = deps([{ ok: true, record: {} as never, next: { state: 'funded', jobId: '57400' } }]);
  const funded = await boardHireStep(POSTER, uuid(1), {}, d);
  assert.deepEqual(funded.kind === 'funded' && funded.jobId, '57400');
  assert.equal(store.get('req-open')?.state, 'awarded');
  assert.equal(store.get('req-open')?.awardedBidId, uuid(1));
  const after = deps([]);
  const again = await boardHireStep(POSTER, uuid(1), {}, after.d);
  assert.equal(again.kind === 'funded' && again.jobId, '57400', 'read from what was kept, with no call to the chain');
  const other = await boardHireStep(POSTER, uuid(2), {}, after.d);
  assert.match(other.kind === 'refused' ? other.reason : '', /Another proposal was chosen/);
});

test('a proposal chosen by signature is prepared as that choice', async () => {
  const { d, prepared } = deps([call('approve')]);
  await boardHireStep(POSTER, uuid(4), {}, d);
  assert.equal(prepared[0].proposalId, uuid(4));
});

test('a refusal from preparing the hire is passed on, and nothing is kept', async () => {
  const { d } = deps([]);
  store.add(request('req-refused'));
  store.placeBid(bid(uuid(7), 'req-refused'));
  const refusing: HireDeps = { ...d, prepare: async () => ({ ok: false, reason: 'Pokter could not prepare the hire: the agent asked more than it proposed. Nothing was prepared.' }) };
  const outcome = await boardHireStep(POSTER, uuid(7), {}, refusing);
  assert.equal(outcome.kind === 'refused' && outcome.reason, 'Pokter could not prepare the hire: the agent asked more than it proposed. Nothing was prepared.');
  assert.equal(store.boardHire(POSTER, uuid(7)), null);
});
