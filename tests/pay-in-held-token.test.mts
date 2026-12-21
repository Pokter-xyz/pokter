import assert from 'node:assert/strict';
import test from 'node:test';

import { parseUnits } from 'viem';

import { draftTokenFor } from '../src/lib/board/drafts';
import { fundsVerdict } from '../src/lib/board/hire-funds';
import { hireShortReply } from '../src/lib/board/hire-reply';

/*
 * A holder pays in a dollar token they already hold. Most posters on the
 * board held no USDT, the only token their requests were priced in, so
 * nothing they were offered could be paid for. Two things follow: a new
 * request is priced in a dollar token the wallet can pay with, and a hire
 * that is short says to swap another dollar token first, which costs little
 * and leaves the BNB for gas.
 */

const GAS = 50_000_000n;
const USDT = { address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18, symbol: 'USDT' };
const USDC = { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18, symbol: 'USDC' };
const USD1 = { address: '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d', decimals: 18, symbol: 'USD1' };
const SIX = { address: '0x0000000000000000000000000000000000000006', decimals: 6, symbol: 'SIX' };
const units = (t: { decimals: number }, whole: string) => parseUnits(whole, t.decimals);

test('a request is priced in USDT when the wallet can pay in USDT, whatever else it holds', () => {
  const held = [
    { token: USDT, balance: units(USDT, '0.05') },
    { token: USDC, balance: units(USDC, '5') },
  ];
  assert.equal(draftTokenFor(USDT, held, 0.05), USDT);
});

test('a wallet short of USDT gets a request in the dollar token it holds enough of, the largest such holding', () => {
  assert.equal(draftTokenFor(USDT, [{ token: USDT, balance: 0n }, { token: USDC, balance: units(USDC, '0.1') }], 0.1), USDC);
  const both = [
    { token: USDC, balance: units(USDC, '0.2') },
    { token: USD1, balance: units(USD1, '0.9') },
  ];
  assert.equal(draftTokenFor(USDT, both, 0.1), USD1);
  assert.equal(draftTokenFor(USDT, [{ token: SIX, balance: units(SIX, '0.1') }], 0.1), SIX, 'compared in each token’s own decimals');
});

test('a wallet that cannot pay in any dollar token keeps USDT, and the hire’s balance check explains', () => {
  assert.equal(draftTokenFor(USDT, [{ token: USDC, balance: units(USDC, '0.09') }], 0.1), USDT);
  assert.equal(draftTokenFor(USDT, [], 0.05), USDT);
});

test('a hire short of USDT names another dollar token that covers the shortfall, the largest holding', () => {
  const verdict = fundsVerdict(
    {
      token: units(USDT, '0.02'),
      bnb: parseUnits('1', 18),
      gasPrice: GAS,
      stables: [
        { symbol: 'USDC', balance: units(USDC, '0.03'), decimals: 18 },
        { symbol: 'USD1', balance: units(USD1, '0.5'), decimals: 18 },
        { symbol: 'SIX', balance: units(SIX, '0.01'), decimals: 6 },
      ],
    },
    { price: units(USDT, '0.05'), decimals: 18, symbol: 'USDT' },
  );
  assert.ok(!verdict.ok && verdict.token);
  assert.deepEqual(verdict.token.swapFrom, { symbol: 'USD1', held: '0.5' });
  assert.equal(verdict.token.short, '0.03');
});

test('no other dollar token is named when none covers the shortfall, or when none was read', () => {
  const thin = fundsVerdict(
    { token: 0n, bnb: parseUnits('1', 18), gasPrice: GAS, stables: [{ symbol: 'USDC', balance: units(USDC, '0.04'), decimals: 18 }] },
    { price: units(USDT, '0.05'), decimals: 18, symbol: 'USDT' },
  );
  assert.ok(!thin.ok && thin.token && thin.token.swapFrom === undefined);
  const unread = fundsVerdict({ token: 0n, bnb: parseUnits('1', 18), gasPrice: GAS }, { price: units(USDT, '0.05'), decimals: 18, symbol: 'USDT' });
  assert.ok(!unread.ok && unread.token && unread.token.swapFrom === undefined);
});

test('the reply offers the dollar-token swap first, and BNB only as the alternative', () => {
  const choice = { bidId: 'bid-1', agentName: 'Touchstone by Pokter', price: '0.05 USDT' };
  const withStable = hireShortReply({
    origin: 'https://pokter.xyz',
    wallet: '0x317295',
    choice,
    verdict: { gasBudget: '0.00015', token: { short: '0.05', held: '0', price: '0.05', symbol: 'USDT', swapFrom: { symbol: 'USDC', held: '0.1' } } },
  });
  const lines = withStable.split('\n');
  const stable = lines.findIndex((l) => l.startsWith('The wallet also holds 0.1 USDC.'));
  const bnb = lines.findIndex((l) => l.startsWith('Otherwise, ask the holder whether to swap about 0.05 USDT worth of their BNB'));
  assert.ok(stable > 0 && bnb > stable, withStable);
  assert.match(lines[stable], /swap about 0\.05 USDC into USDT/);
  assert.match(lines[stable], /keeps the wallet's BNB for gas/);

  const without = hireShortReply({ origin: 'https://pokter.xyz', wallet: '0xabc', choice, verdict: { gasBudget: '0.00015', token: { short: '0.05', held: '0', price: '0.05', symbol: 'USDT' } } });
  assert.doesNotMatch(without, /also holds|Otherwise/);
  assert.match(without, /^Ask the holder whether to swap about 0\.05 USDT worth of their BNB/m);
});
