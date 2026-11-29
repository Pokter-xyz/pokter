import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { decodeFunctionData, getAddress, type Address, type Hex } from 'viem';

/*
 * Reviewing a paid agent on PokterBoard from Binance AI Pro. The answers
 * arrive in a link, so each is read strictly; the board call is given only
 * once the board would take it from the job's own wallet; and the comment
 * kept for it is shown only when the board's own event carries its hash,
 * from that wallet, checked by the same code the record route uses.
 */

const dir = mkdtempSync(join(tmpdir(), 'pokter-board-review-'));
process.env.REVIEW_DB_PATH = join(dir, 'reviews.db');
process.env.JOB_DB_PATH = join(dir, 'jobs.db');
process.env.BRIEF_DB_PATH = join(dir, 'briefs.db');
process.env.RATE_LIMIT_DB_PATH = join(dir, 'rate-limit.db');

const { readReviewAnswers, boardReviewChoices, boardReviewStep, publishBoardReviewTexts } = await import('../../src/lib/board/review-server');
const { getReviewStore } = await import('../../src/lib/reviews/store');
const { BOARD_ABI, commentHash, reviewFlags } = await import('../../src/lib/board/contract');
const { encodePokterJobEnvelope } = await import('../../src/lib/erc8183/job-envelope');

const BOARD: Address = getAddress('0xF9c882896424e7aA2CD71334FC8D8E95025E69C0');
const BUYER: Address = getAddress('0x564cbb1c360af36681591f47af469913b6364431');
const PROVIDER: Address = getAddress('0x00000000000000000000000000000000000000cc');
const description = encodePokterJobEnvelope({ identityChainId: 56, agentTokenId: '374115', agentName: 'Touchstone by Pokter', category: 'token-safety', provider: PROVIDER, task: 'Check CAKE.' });
const chainJob = (over: Record<string, unknown> = {}) => ({ client: BUYER, provider: PROVIDER, statusName: 'COMPLETED', submittedAt: 1_795_000_000n, description, ...over }) as never;
const hired = (jobId: string, over: Record<string, unknown> = {}) =>
  ({ id: `56:${jobId}`, jobId, chainId: 56, isTestnet: false, agentChainId: 56, agentTokenId: '374115', agentName: 'Touchstone by Pokter', provider: PROVIDER, client: BUYER, task: 'Check CAKE.', budgetRaw: '50000000000000000', paymentToken: getAddress('0x55d398326f99059fF775485246999027B3197955'), expiredAt: '', hiredAt: `2026-11-2${jobId.slice(-1)}T00:00:00.000Z`, hireTxHash: null, status: 'COMPLETED', statusCheckedAt: '', deliverableUrl: null, settleTxHash: null, ...over }) as never;

test('the answers in the link are read strictly, and each problem is named', () => {
  const ok = readReviewAnswers({ stars: '4', promised: 'Yes', speed: 'on time', again: 'no', comment: '  Quick and clear.  ' });
  assert.deepEqual(ok, { ok: true, content: { rating: 4, deliveredAsPromised: true, speed: 'on-time', wouldHireAgain: false, comment: 'Quick and clear.' } });
  assert.deepEqual(readReviewAnswers({ stars: '5', promised: 'no', speed: 'early', again: 'yes', comment: null }), { ok: true, content: { rating: 5, deliveredAsPromised: false, speed: 'early', wouldHireAgain: true, comment: '' } });
  const bad = readReviewAnswers({ stars: 'STARS', promised: 'YES_OR_NO', speed: 'soon', again: '', comment: 'x'.repeat(501) });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.ok ? [] : bad.problems, [
    'stars must be a whole number from 1 to 5',
    'promised must be yes or no',
    'speed must be early, on-time or late',
    'again must be yes or no',
    'the comment is 501 characters, and may be at most 500',
  ], 'a link sent with its placeholders unfilled is refused, not read as answers');
  assert.equal(readReviewAnswers({ stars: '4.5', promised: 'yes', speed: 'late', again: 'yes', comment: '' }).ok, false);
});

test('the list sorts the wallet’s jobs by where they stand, and needs an Agent ID', async () => {
  assert.equal((await boardReviewChoices(BUYER, { holdsAgentId: async () => false })).kind, 'no-agent-id');
  assert.equal((await boardReviewChoices(BUYER, { holdsAgentId: async () => true, jobsOf: () => [] })).kind, 'none');
  const states: Record<string, Record<string, unknown>> = {
    '57231': { statusName: 'COMPLETED' },
    '57232': { statusName: 'SUBMITTED', submittedAt: 1_795_000_000n },
    '57233': { statusName: 'FUNDED', submittedAt: 0n },
    '57234': { statusName: 'EXPIRED', submittedAt: 0n },
    '57235': { statusName: 'COMPLETED', client: PROVIDER },
  };
  const out = await boardReviewChoices(BUYER, {
    holdsAgentId: async () => true,
    jobsOf: () => [hired('57231'), hired('57232'), hired('57233'), hired('57234'), hired('57235'), hired('57236'), hired('57237', { chainId: 97 }), hired('57238', { origin: 'elsewhere' })],
    readJob: async (jobId) => chainJob(states[jobId] ?? {}),
    reviewedJobs: () => new Set(['57236']),
    reviewWindowSeconds: 7 * 86_400,
  });
  assert.equal(out.kind, 'jobs');
  if (out.kind !== 'jobs') return;
  assert.deepEqual(out.reviewable.map((j) => j.jobId), ['57231']);
  assert.deepEqual(out.settling.map((j) => [j.jobId, j.opensAt]), [['57232', new Date((1_795_000_000 + 7 * 86_400) * 1000).toISOString()]]);
  assert.deepEqual(out.working.map((j) => j.jobId), ['57233']);
  assert.deepEqual(out.reviewed.map((j) => j.jobId), ['57236']);
  assert.equal(out.reviewable[0].amount, '0.05 USDT');
  assert.equal(out.reviewable[0].agentPath, '/agents/56/374115');
});

const CONTENT = { rating: 4, deliveredAsPromised: true, speed: 'early' as const, wouldHireAgain: true, comment: 'Quick and clear.' };

test('the board call is given once the board would take it, and its comment is kept for when it lands', async () => {
  const simulated: unknown[] = [];
  const ready = await boardReviewStep(BUYER, '57231', CONTENT, {
    board: BOARD,
    readJob: async () => chainJob(),
    holdsAgentId: async () => true,
    simulate: async (review) => {
      simulated.push(review);
      return { ok: true };
    },
    jobsOf: () => [hired('57231')],
  });
  assert.equal(ready.kind, 'ready');
  if (ready.kind !== 'ready') return;
  assert.equal(simulated.length, 1, 'simulated from the wallet before it is given');
  assert.equal(ready.call.to, BOARD);
  const decoded = decodeFunctionData({ abi: BOARD_ABI, data: ready.call.data });
  assert.equal(decoded.functionName, 'review');
  assert.deepEqual(decoded.args, [57231n, 4, reviewFlags(CONTENT), commentHash(CONTENT.comment)]);
  assert.equal(ready.agentName, 'Touchstone by Pokter');
  assert.equal(ready.agentPath, '/agents/56/374115');
  assert.deepEqual(getReviewStore().boardReviewText(56, '57231', commentHash(CONTENT.comment))?.content, CONTENT);

  const refused = await boardReviewStep(BUYER, '57231', CONTENT, { board: BOARD, readJob: async () => chainJob({ client: PROVIDER }), holdsAgentId: async () => true, simulate: async () => ({ ok: true }), jobsOf: () => [] });
  assert.equal(refused.kind === 'refused' && refused.reason, 'Only the wallet that funded job #57231 can review it.');
  const notEnded = await boardReviewStep(BUYER, '57232', CONTENT, { board: BOARD, readJob: async () => chainJob({ statusName: 'SUBMITTED' }), holdsAgentId: async () => true, simulate: async () => ({ ok: true }), jobsOf: () => [] });
  assert.match(notEnded.kind === 'refused' ? notEnded.reason : '', /has not ended yet/);
  assert.equal(getReviewStore().boardReviewText(56, '57232', commentHash(CONTENT.comment)), null, 'nothing kept for a review the board would refuse');
});

test('the board’s review event shows the kept comment, from the job’s wallet only, once', async () => {
  const recorded: Array<{ jobId: string; content: unknown; hash: Hex }> = [];
  const record = async (input: { jobId: string; content: unknown; hash: Hex }) => {
    recorded.push(input);
    return { ok: true as const, review: null };
  };
  const event = (over: Record<string, unknown> = {}) => ({
    tx: `0x${'ab'.repeat(32)}` as Hex,
    logIndex: 0,
    blockNumber: 1,
    time: null,
    kind: 'review' as const,
    wallet: BUYER.toLowerCase(),
    jobId: '57231',
    provider: PROVIDER.toLowerCase(),
    rating: 4,
    flags: reviewFlags(CONTENT),
    commentHash: commentHash(CONTENT.comment),
    ...over,
  });
  const other = await publishBoardReviewTexts([event({ wallet: PROVIDER.toLowerCase() }), event({ commentHash: commentHash('Something else.') }), event({ kind: 'request' })], { record: record as never, board: BOARD });
  assert.deepEqual(other.published, [], 'another wallet, another comment, or another kind of event shows nothing');
  assert.equal(recorded.length, 0);

  const shown = await publishBoardReviewTexts([event()], { record: record as never, board: BOARD });
  assert.deepEqual(shown.published, ['57231']);
  assert.deepEqual(recorded.map((r) => [r.jobId, r.content, r.hash]), [['57231', CONTENT, `0x${'ab'.repeat(32)}`]]);
  assert.equal(getReviewStore().boardReviewText(56, '57231', commentHash(CONTENT.comment)), null, 'the text is let go once shown');
  assert.deepEqual((await publishBoardReviewTexts([event()], { record: record as never, board: BOARD })).published, [], 'a scan read again shows nothing twice');

  getReviewStore().saveBoardReviewText({ chainId: 56, jobId: '57239', commentHash: commentHash(''), wallet: BUYER, content: { ...CONTENT, comment: '' }, createdAt: '2026-11-30T00:00:00.000Z' });
  const refusing = async () => ({ ok: false as const, status: 409, error: 'The recorded rating does not match the review.' });
  const kept = await publishBoardReviewTexts([event({ jobId: '57239', commentHash: commentHash('') })], { record: refusing as never, board: BOARD });
  assert.deepEqual(kept.published, []);
  assert.ok(getReviewStore().boardReviewText(56, '57239', commentHash('')), 'a review that does not check out keeps its text and shows nothing');
});
