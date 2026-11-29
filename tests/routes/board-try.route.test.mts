import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { decodeFunctionData, getAddress, type Address } from 'viem';

/*
 * `/board/try.txt`: what Binance AI Pro fetches with the holder's wallet.
 * Plain text, never cached, and the call in it is exactly the board's
 * `postRequest` for the request prepared for that wallet, with no value.
 */

const dir = mkdtempSync(join(tmpdir(), 'pokter-board-try-'));
process.env.BRIEF_DB_PATH = join(dir, 'briefs.db');
process.env.RATE_LIMIT_DB_PATH = join(dir, 'rate-limit.db');
process.env.NEXT_PUBLIC_HIRE_TOKENS = '56:0x55d398326f99059fF775485246999027B3197955';

const { getBriefStore } = await import('../../src/lib/briefs/store');
const { BOARD_ABI } = await import('../../src/lib/board/contract');
const { boardTryFor, TOUCHSTONE_PRICE_U } = await import('../../src/lib/board/drafts-server');
const { draftAnswerer } = await import('../../src/lib/board/drafts');
const { tryReadyReply } = await import('../../src/lib/board/try-reply');
const { GET: tryRoute } = await import('../../src/app/(site)/board/try.txt/route');

const BOARD: Address = getAddress('0xF9c882896424e7aA2CD71334FC8D8E95025E69C0');
const ALICE: Address = getAddress('0x564cbb1c360af36681591f47af469913b6364431');
const NOW = Date.parse('2026-11-29T12:00:00.000Z');

test('the reply for a holder carries the exact call to the board for its prepared request, with a value of 0', async () => {
  const ready = await boardTryFor(ALICE, BOARD, false, { store: getBriefStore(), now: NOW, holds: async () => true, simulate: async () => ({ ok: true as const }) });
  assert.ok(ready.kind === 'ready');
  const text = tryReadyReply({ origin: 'https://pokter.xyz', draft: ready.draft, call: ready.call, answerer: draftAnswerer(ready.draft.content, TOUCHSTONE_PRICE_U) });
  const lines = text.split('\n');
  assert.equal(lines[0], `PokterBoard request ready for ${ALICE}`);
  assert.ok(lines.includes(`To: ${BOARD}`));
  assert.ok(lines.includes('Value: 0'));
  const data = lines.find((line) => line.startsWith('Input data: '))?.slice('Input data: '.length) as `0x${string}`;
  const decoded = decodeFunctionData({ abi: BOARD_ABI, data });
  assert.equal(decoded.functionName, 'postRequest');
  assert.deepEqual(decoded.args, [ready.draft.briefHash, BigInt(ready.draft.boardExpiry)]);
  assert.ok(text.includes(`https://pokter.xyz/requests/${ready.draft.requestId}`));
});

test('the plain-text route explains the wallet parameter, without caching', async () => {
  const response = await tryRoute(new Request('https://pokter.xyz/board/try.txt'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-pokter-status'), 'usage');
  assert.match(await response.text(), /Agentic Wallet on BNB Chain, the wallet that holds your Agent ID, as the wallet parameter/);
  const bad = await tryRoute(new Request('https://pokter.xyz/board/try.txt?wallet=me'));
  assert.match(await bad.text(), /^"me" is not a wallet address\./);
});
