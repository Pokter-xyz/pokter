import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { getAddress, type Address } from 'viem';

/*
 * A request prepared for a wallet through /board/try.txt is priced in a
 * dollar token that wallet can pay with, read from its balances: USDT when it
 * holds enough, otherwise the dollar token it does hold, and USDT when it
 * holds none or the balances cannot be read.
 */

const dir = mkdtempSync(join(tmpdir(), 'pokter-board-draft-token-'));
process.env.BRIEF_DB_PATH = join(dir, 'briefs.db');
process.env.REVIEW_DB_PATH = join(dir, 'reviews.db');
process.env.NEXT_PUBLIC_HIRE_TOKENS = '56:0x55d398326f99059fF775485246999027B3197955,56:0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';

const { getBriefStore } = await import('../../src/lib/briefs/store');
const { boardTryFor } = await import('../../src/lib/board/drafts-server');
const { offeredTokens } = await import('../../src/lib/network/tokens');

const BOARD: Address = getAddress('0xF9c882896424e7aA2CD71334FC8D8E95025E69C0');
const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const store = getBriefStore();
const tokens = offeredTokens(56);
const USDT = tokens.find((t) => t.symbol === 'USDT')!;
const USDC = tokens.find((t) => t.symbol === 'USDC')!;
const holder = {
  holds: async () => true,
  simulate: async () => ({ ok: true as const }),
  record: async () => ({ ok: false as const, status: 404, error: 'No post of this request is on PokterBoard yet.' }),
  announce: async () => {},
  categories: ['token-safety'] as const,
};
const wei = (n: string) => BigInt(Math.round(Number(n) * 1e6)) * 10n ** 12n;

test('a wallet holding USDC but no USDT is given a request it can pay, in USDC', async () => {
  const wallet = getAddress('0x3172955000000000000000000000000000000001');
  const ready = await boardTryFor(wallet, BOARD, false, { ...holder, store, now: NOW, stables: async () => [{ token: USDT, balance: 0n }, { token: USDC, balance: wei('0.1') }] });
  assert.ok(ready.kind === 'ready');
  assert.equal(getAddress(ready.draft.content.paymentToken ?? ''), USDC.address);
});

test('a wallet that can pay in USDT keeps USDT, and one that can pay in nothing, or cannot be read, gets USDT', async () => {
  const both = await boardTryFor(getAddress('0x3172955000000000000000000000000000000002'), BOARD, false, {
    ...holder, store, now: NOW, stables: async () => [{ token: USDT, balance: wei('1') }, { token: USDC, balance: wei('5') }],
  });
  assert.ok(both.kind === 'ready' && getAddress(both.draft.content.paymentToken ?? '') === USDT.address);

  const none = await boardTryFor(getAddress('0x3172955000000000000000000000000000000003'), BOARD, false, { ...holder, store, now: NOW, stables: async () => [] });
  assert.ok(none.kind === 'ready' && getAddress(none.draft.content.paymentToken ?? '') === USDT.address);

  const failed = await boardTryFor(getAddress('0x3172955000000000000000000000000000000004'), BOARD, false, {
    ...holder, store, now: NOW, stables: async () => { throw new Error('rpc down'); },
  });
  assert.ok(failed.kind === 'ready' && getAddress(failed.draft.content.paymentToken ?? '') === USDT.address);
});
