import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, getAddress, keccak256, stringToBytes, type Address, type Hex, type Log } from 'viem';

import type { Brief } from '../../src/lib/briefs/model';

/*
 * Requests Pokter writes for PokterBoard, kept in briefs.db until their post
 * shows up: a draft whose text names no poster, for a page that does not
 * know the wallet, and a request prepared for one wallet, for Binance AI Pro
 * fetching `/board/try.txt` with the holder's address. Either is published
 * once, as its poster's request with the post as its proof, by the sweep's
 * read of the board's events or by the page asking. Real SQLite, under the
 * server conditions; the chain is faked.
 */

const dir = mkdtempSync(join(tmpdir(), 'pokter-board-drafts-'));
process.env.BRIEF_DB_PATH = join(dir, 'briefs.db');
process.env.REVIEW_DB_PATH = join(dir, 'reviews.db');
process.env.NEXT_PUBLIC_HIRE_TOKENS = '56:0x55d398326f99059fF775485246999027B3197955';

const { getBriefStore } = await import('../../src/lib/briefs/store');
const { getReviewStore } = await import('../../src/lib/reviews/store');
const { BOARD_ABI } = await import('../../src/lib/board/contract');
const { DRAFT_LIFETIME_MS, DRAFT_PRUNE_GRACE_MS, boardDraftCall } = await import('../../src/lib/board/drafts');
const { boardDraftStatus, boardTryFor, createBoardDrafts, publishBoardDraftPosts, WALLET_REUSE_MS } = await import('../../src/lib/board/drafts-server');
const { indexBoardActivity } = await import('../../src/lib/board/activity-server');
const { requestBriefHash } = await import('../../src/lib/board/requests');

const BOARD: Address = getAddress('0xF9c882896424e7aA2CD71334FC8D8E95025E69C0');
const ALICE: Address = getAddress('0x564cbb1c360af36681591f47af469913b6364431');
const BOB: Address = getAddress('0x7751be7b2ba4141d5e32ef14e9e5cc73e9d7bf0c');
const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const TX = (b: string) => `0x${b.repeat(32)}` as Hex;
const store = getBriefStore();

const announced: string[] = [];
const announce = async (brief: Brief) => {
  announced.push(brief.id);
};

/** The board's `RequestPosted` log, as a scan or a receipt returns it. */
function posted(args: { requestId: bigint; poster: Address; briefHash: Hex; expiresAt: bigint }, at: { block: number; tx: Hex }): Log {
  return {
    address: BOARD,
    topics: encodeEventTopics({ abi: BOARD_ABI, eventName: 'RequestPosted', args: { requestId: args.requestId, poster: args.poster } }) as [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint64' }], [args.briefHash, args.expiresAt]),
    blockNumber: BigInt(at.block),
    logIndex: 0,
    transactionHash: at.tx,
    blockHash: null,
    transactionIndex: 0,
    removed: false,
  } as unknown as Log;
}

/** The board's events as the sweep stores them. */
function event(requestId: string, wallet: Address, briefHash: Hex, tx: Hex, time = new Date(NOW + 60_000).toISOString()) {
  return { tx, logIndex: 0, blockNumber: 100, time, kind: 'request' as const, wallet: wallet.toLowerCase(), requestId, briefHash, expiresAt: Math.floor(NOW / 1000) + 30 * 86_400 };
}

const holder = {
  holds: async () => true,
  simulate: async () => ({ ok: true as const }),
  record: async () => ({ ok: false as const, status: 404, error: 'No post of this request is on PokterBoard yet.' }),
  announce,
};

test('drafts are kept with their own hash, found by it, posted once, and the unused ones are deleted on write', () => {
  const [a, b] = createBoardDrafts(2, { store, now: NOW })!;
  assert.notEqual(a.briefHash, b.briefHash);
  assert.notEqual(a.ref, b.ref);
  assert.deepEqual(store.boardDraft(a.id), a, 'kept exactly');
  assert.deepEqual(
    store.openBoardDraftsByHash([b.briefHash.toUpperCase().replace('0X', '0x'), TX('ee')]).map((d) => d.id),
    [b.id],
    'found by hash, whatever its case',
  );
  assert.equal(store.markBoardDraftPosted(a.id), true);
  assert.equal(store.markBoardDraftPosted(a.id), false, 'only once');
  assert.deepEqual(store.openBoardDraftsByHash([a.briefHash]), [], 'a posted draft is not looked up again');

  /* Eight days and a moment on, writing a draft deletes the unused one, and keeps the posted one. */
  const later = NOW + DRAFT_LIFETIME_MS + DRAFT_PRUNE_GRACE_MS + 1;
  const [c] = createBoardDrafts(1, { store, now: later })!;
  assert.equal(store.boardDraft(b.id), null, 'unused past its lifetime and grace: gone');
  assert.equal(store.boardDraft(a.id)?.status, 'posted', 'posted: kept');
  assert.ok(store.boardDraft(c.id));
});

test('the sweep publishes a draft posted on the board once, as the request of the wallet that posted it', async () => {
  process.env.POKTER_BOARD_ADDRESS = BOARD;
  process.env.POKTER_BOARD_FROM_BLOCK = '1000';
  const [draft] = createBoardDrafts(1, { store, now: NOW })!;
  const stranger = TX('99');
  const logs = [
    posted({ requestId: 41n, poster: BOB, briefHash: draft.briefHash, expiresAt: BigInt(draft.boardExpiry) }, { block: 1_100, tx: TX('a1') }),
    posted({ requestId: 42n, poster: ALICE, briefHash: stranger, expiresAt: BigInt(draft.boardExpiry) }, { block: 1_200, tx: TX('a2') }),
  ];
  const client = {
    getBlockNumber: async () => 1_300n + 20n,
    getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => logs.filter((l) => (l.blockNumber as bigint) >= fromBlock && (l.blockNumber as bigint) <= toBlock),
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: BigInt(Math.floor(NOW / 1000)) + blockNumber }),
  };
  const publishDrafts = (events: Parameters<typeof publishBoardDraftPosts>[0]) => publishBoardDraftPosts(events, { store, announce, now: NOW });
  announced.length = 0;

  const first = await indexBoardActivity({ client: client as never, publishDrafts });
  assert.equal(first.draftsPublished, 1, 'the post with no draft behind it is passed over');
  const brief = store.get(draft.requestId);
  assert.ok(brief);
  assert.equal(brief.poster.toLowerCase(), BOB.toLowerCase(), 'the wallet that posted it');
  assert.equal(brief.postedAt, new Date((Math.floor(NOW / 1000) + 1_100) * 1000).toISOString(), 'when its block was made');
  assert.equal(brief.proof, 'board');
  assert.equal(brief.signature, '0x');
  assert.equal(brief.boardRef, draft.ref);
  assert.deepEqual(brief.board, { requestId: '41', tx: TX('a1'), expiresAt: new Date(draft.boardExpiry * 1000).toISOString(), closedTx: null });
  assert.equal(requestBriefHash(brief), draft.briefHash, 'the stored request rebuilds the hash its post committed to');
  assert.equal(brief.title, draft.content.title);
  assert.equal(brief.budgetRaw, draft.content.budgetRaw);
  assert.equal(store.boardDraft(draft.id)?.status, 'posted');
  assert.deepEqual(announced, [draft.requestId]);
  assert.equal(store.all().filter((b) => b.board?.requestId === '42').length, 0, 'a post whose hash is no draft’s publishes nothing');

  /* The chunk read again: nothing twice. */
  getReviewStore().setBoardScan(BOARD, 1000, new Date(NOW).toISOString());
  const again = await indexBoardActivity({ client: client as never, publishDrafts });
  assert.equal(again.draftsPublished, 0);
  assert.equal(store.all().filter((b) => b.id === draft.requestId).length, 1);
  assert.deepEqual(announced, [draft.requestId], 'announced once');
});

test('a hash posted twice is the first poster’s, and a post after the draft stopped being kept is not published', async () => {
  const [twice, late] = createBoardDrafts(2, { store, now: NOW })!;
  const lateAt = new Date(NOW + DRAFT_LIFETIME_MS + 60_000).toISOString();
  const result = await publishBoardDraftPosts(
    [event('50', ALICE, twice.briefHash, TX('b1')), event('51', BOB, twice.briefHash, TX('b2')), event('52', ALICE, late.briefHash, TX('b3'), lateAt)],
    { store, announce },
  );
  assert.deepEqual(result.published, [twice.requestId]);
  assert.equal(store.get(twice.requestId)?.poster.toLowerCase(), ALICE.toLowerCase());
  assert.equal(store.get(twice.requestId)?.board?.requestId, '50');
  assert.equal(store.get(late.requestId), null);
  assert.equal(store.boardDraft(late.id)?.status, 'open');
});

test('the page sees its draft posted within seconds: waiting with no post, then posted by the wallet that sent it', async () => {
  const [draft] = createBoardDrafts(1, { store, now: NOW })!;
  const never = async (): Promise<never> => {
    throw new Error('not asked');
  };
  const asked: unknown[] = [];
  const waiting = await boardDraftStatus(draft.id, BOARD, {
    store,
    now: NOW,
    find: async (_board, find) => {
      asked.push(find);
      return null;
    },
    read: never,
    announce,
  });
  assert.deepEqual(waiting, { status: 'waiting' });
  assert.deepEqual(asked, [{ post: { poster: undefined, briefHash: draft.briefHash } }], 'looked up by its hash alone');

  const sent = {
    from: ALICE,
    to: BOARD,
    input: boardDraftCall(draft, BOARD).data,
    succeeded: true,
    logs: [posted({ requestId: 60n, poster: ALICE, briefHash: draft.briefHash, expiresAt: BigInt(draft.boardExpiry) }, { block: 2_000, tx: TX('c1') })],
    blockNumber: 2_000n,
  };
  const found = await boardDraftStatus(draft.id, BOARD, { store, now: NOW + 30_000, find: async () => TX('c1'), read: async () => sent, blockTime: async () => '2026-11-29T12:00:20.000Z', announce });
  assert.deepEqual(found, { status: 'posted', requestId: draft.requestId });
  const brief = store.get(draft.requestId);
  assert.equal(brief?.poster.toLowerCase(), ALICE.toLowerCase());
  assert.equal(brief?.postedAt, '2026-11-29T12:00:20.000Z');
  assert.equal(brief?.board?.tx, TX('c1'));

  assert.deepEqual(await boardDraftStatus(draft.id, BOARD, { store, find: never, read: never }), { status: 'posted', requestId: draft.requestId }, 'asked again: no chain read');
  assert.equal(await boardDraftStatus('no-such-draft', BOARD, { store }), null);

  const [old] = createBoardDrafts(1, { store, now: NOW })!;
  assert.deepEqual(await boardDraftStatus(old.id, BOARD, { store, now: NOW + DRAFT_LIFETIME_MS + 1, find: never }), { status: 'expired' });
});

test('a fetch with a wallet gets a request prepared for it, the same one when it asks again, and a new one with new=1', async () => {
  announced.length = 0;
  const first = await boardTryFor(ALICE, BOARD, false, { ...holder, store, now: NOW });
  assert.equal(first.kind, 'ready');
  assert.ok(first.kind === 'ready');
  assert.equal(first.reused, false);
  const { draft, call } = first;
  assert.equal(draft.poster, ALICE);
  assert.equal(draft.ref, null);
  assert.equal(draft.postedAt, new Date(NOW).toISOString());
  assert.match(draft.text, new RegExp(`^Pokter posted brief\\nPosted by: ${ALICE.toLowerCase()}\\nAt: ${draft.postedAt}\\n`), 'the ordinary request text, naming the wallet');
  assert.equal(draft.briefHash, keccak256(stringToBytes(draft.text)));
  assert.ok(['token-safety', 'yield', 'grid-trading'].includes(draft.content.category ?? ''), 'one of the kinds written for any wallet');

  /* The exact call to the board, with no value. */
  assert.equal(call.to, BOARD);
  assert.equal(call.value, '0');
  const decoded = decodeFunctionData({ abi: BOARD_ABI, data: call.data });
  assert.equal(decoded.functionName, 'postRequest');
  assert.deepEqual(decoded.args, [draft.briefHash, BigInt(draft.boardExpiry)]);

  const again = await boardTryFor(ALICE, BOARD, false, { ...holder, store, now: NOW + 5 * 60_000, holds: async () => assert.fail('a kept request is not prepared again') });
  assert.ok(again.kind === 'ready' && again.reused);
  assert.equal(again.draft.briefHash, draft.briefHash, 'a second fetch puts no second hash in front of the wallet');
  assert.equal(again.call.data, call.data);

  const replaced = await boardTryFor(ALICE, BOARD, true, { ...holder, store, now: NOW + 6 * 60_000 });
  assert.ok(replaced.kind === 'ready' && !replaced.reused);
  assert.notEqual(replaced.draft.briefHash, draft.briefHash);
  const after = await boardTryFor(ALICE, BOARD, false, { ...holder, store, now: NOW + 7 * 60_000 });
  assert.ok(after.kind === 'ready' && after.draft.briefHash === replaced.draft.briefHash, 'the new one is the one given from then on');

  const tomorrow = await boardTryFor(ALICE, BOARD, false, { ...holder, store, now: NOW + 6 * 60_000 + WALLET_REUSE_MS });
  assert.ok(tomorrow.kind === 'ready' && !tomorrow.reused, 'a day on, a fresh request, so its posted time is not a day old');

  const bobs = await boardTryFor(BOB, BOARD, false, { ...holder, store, now: NOW });
  assert.ok(bobs.kind === 'ready' && bobs.draft.briefHash !== draft.briefHash, 'every wallet its own request');
});

test('a wallet with no Agent ID, a board that refuses, and too many fresh requests are each said plainly', async () => {
  const stranger = getAddress('0x00000000000000000000000000000000000a11ce');
  assert.deepEqual(await boardTryFor(stranger, BOARD, false, { ...holder, store, now: NOW, holds: async () => false }), { kind: 'no-agent-id' });
  assert.equal(store.latestBoardDraftFor(stranger, new Date(NOW - DRAFT_LIFETIME_MS).toISOString()), null, 'nothing kept for it');
  const refused = await boardTryFor(stranger, BOARD, false, { ...holder, store, now: NOW, simulate: async () => ({ ok: false, reason: 'The request has stopped taking proposals, so it cannot be posted.' }) });
  assert.deepEqual(refused, { kind: 'refused', reason: 'The request has stopped taking proposals, so it cannot be posted.' });
  assert.deepEqual(await boardTryFor(stranger, BOARD, true, { ...holder, store, now: NOW, allowFresh: () => false }), { kind: 'limited' });
});

test('a prepared request is published by the sweep for its own wallet’s post only, and a fetch after that says it is posted', async () => {
  const carol = getAddress('0x2b5ad5c4795c026514f8317c7a215e218dccd6cf');
  const ready = await boardTryFor(carol, BOARD, false, { ...holder, store, now: NOW });
  assert.ok(ready.kind === 'ready');
  const { draft } = ready;

  const copied = await publishBoardDraftPosts([event('70', BOB, draft.briefHash, TX('d1'))], { store, announce });
  assert.deepEqual(copied.published, [], 'its text names another wallet, so another wallet’s post of it is not its request');
  const own = await publishBoardDraftPosts([event('71', carol, draft.briefHash, TX('d2'))], { store, announce });
  assert.deepEqual(own.published, [draft.requestId]);
  const brief = store.get(draft.requestId);
  assert.ok(brief);
  assert.equal(brief.poster.toLowerCase(), carol.toLowerCase());
  assert.equal(brief.postedAt, draft.postedAt, 'the time its text carries');
  assert.equal(brief.proof, 'board');
  assert.equal(brief.boardRef ?? null, null);
  assert.equal(brief.board?.requestId, '71');
  assert.equal(requestBriefHash(brief), draft.briefHash);

  const posted = await boardTryFor(carol, BOARD, false, { ...holder, store, now: NOW + 60_000 });
  assert.equal(posted.kind, 'posted');
  const fresh = await boardTryFor(carol, BOARD, true, { ...holder, store, now: NOW + 60_000 });
  assert.ok(fresh.kind === 'ready' && fresh.draft.briefHash !== draft.briefHash, 'new=1 still gives another');
});

test('a fetch again finds a post the sweep has not read yet, and publishes it then', async () => {
  const dave = getAddress('0x1111111111111111111111111111111111111111');
  const ready = await boardTryFor(dave, BOARD, false, { ...holder, store, now: NOW });
  assert.ok(ready.kind === 'ready');
  const fakeBrief = { id: ready.draft.requestId } as Brief;
  const asked: unknown[] = [];
  const found = await boardTryFor(dave, BOARD, false, {
    ...holder,
    store,
    now: NOW + 60_000,
    record: async (input) => {
      asked.push(input);
      return { ok: true, created: true, brief: fakeBrief };
    },
  });
  assert.equal(found.kind, 'posted');
  assert.deepEqual(asked, [{ poster: dave, postedAt: ready.draft.postedAt, content: ready.draft.content }], 'checked as the record step checks a post');
  assert.equal(store.boardDraft(ready.draft.id)?.status, 'posted');
});

test('a wallet can ask for a kind, gets a request about its own loan when it has one, and never about one it lacks', async () => {
  const CAROL: Address = getAddress('0x31729550b2a8f1e0b1c0a1f2e3d4c5b6a7980123');
  const DAVE: Address = getAddress('0x40371407c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6');
  const none = async () => false;

  const yieldOne = await boardTryFor(CAROL, BOARD, false, { ...holder, store, now: NOW, kind: 'yield', hasPosition: none });
  assert.ok(yieldOne.kind === 'ready');
  assert.equal(yieldOne.draft.content.category, 'yield');
  assert.deepEqual(yieldOne.eligible, ['token-safety', 'yield', 'grid-trading'], 'no position, so only the kinds open to anyone');

  const asked = await boardTryFor(CAROL, BOARD, false, { ...holder, store, now: NOW + 60_000, kind: 'grid-trading', hasPosition: none });
  assert.ok(asked.kind === 'ready' && !asked.reused, 'asking for another kind prepares a new request');
  assert.equal(asked.draft.content.category, 'grid-trading');

  const refusedKind = await boardTryFor(CAROL, BOARD, true, { ...holder, store, now: NOW + 2 * 60_000, kind: 'health-factor', hasPosition: none });
  assert.ok(refusedKind.kind === 'ready');
  assert.notEqual(refusedKind.draft.content.category, 'health-factor', 'no Venus loan, so no request about one');

  const failing = async () => {
    throw new Error('rpc down');
  };
  const unread = await boardTryFor(DAVE, BOARD, false, { ...holder, store, now: NOW, hasPosition: failing });
  assert.ok(unread.kind === 'ready' && !['health-factor', 'rebalancing'].includes(unread.draft.content.category ?? ''), 'a failed read counts as no position');

  const loan = await boardTryFor(DAVE, BOARD, true, { ...holder, store, now: NOW + 60_000, hasPosition: async (kind) => kind === 'venus' });
  assert.ok(loan.kind === 'ready');
  assert.equal(loan.draft.content.category, 'health-factor', 'a holder with a Venus loan is asked about it');
  assert.ok(loan.draft.content.brief.includes(DAVE), 'about the poster’s own wallet');
  assert.ok(loan.eligible?.includes('health-factor') && !loan.eligible.includes('rebalancing'));

  const off = await boardTryFor(DAVE, BOARD, true, { ...holder, store, now: NOW + 2 * 60_000, categories: ['token-safety'], hasPosition: async () => true });
  assert.ok(off.kind === 'ready');
  assert.equal(off.draft.content.category, 'token-safety', 'a kind switched off is never written, position or not');
});

test('page drafts rotate through the kinds open to anyone, and token checks do not repeat a token handed out lately', () => {
  const drafts = createBoardDrafts(6, { store, now: NOW + 3_600_000, categories: ['token-safety', 'yield', 'grid-trading', 'health-factor'] })!;
  const kinds = drafts.map((d) => d.content.category);
  assert.ok(!kinds.includes('health-factor'), 'a draft names no poster, so it is never about a poster’s position');
  for (const kind of ['token-safety', 'yield', 'grid-trading']) assert.ok(kinds.includes(kind), `${kind} is written`);
  const tokens = drafts.filter((d) => d.content.category === 'token-safety').map((d) => d.content.brief.match(/0x[0-9a-fA-F]{40}/)?.[0]);
  assert.equal(new Set(tokens).size, tokens.length, 'no token given twice');
});
