import assert from 'node:assert/strict';
import test from 'node:test';

import { agreementHolds, payChoices, payingSource, paymentWords, readHeld } from '../src/lib/hire/pay-choices';
import type { PayOption, PaySourceId } from '../src/lib/hire/pay-with';
import { enabledHireTokens, knownTokens, offeredTokens } from '../src/lib/network/tokens';

/*
 * "Pay with": the one question about money on the checkout. What is offered,
 * what is greyed out and why, which choice is the one being paid with, and
 * the words for what will leave the wallet.
 */

const [U, USDT, USDC, USD1] = ['U', 'USDT', 'USDC', 'USD1'].map((symbol) => knownTokens(56).find((t) => t.symbol === symbol)!);
const OFFERED = offeredTokens(56, enabledHireTokens(`56:${USDT.address},56:${USDC.address},56:${USD1.address}`));
const E16 = 10n ** 16n;
const PRICE = 5n * E16;
const held = (raw: Partial<Record<'U' | 'USDT' | 'USDC' | 'USD1' | 'BNB', bigint>>) => {
  const source: Record<string, PaySourceId> = { U: U.address, USDT: USDT.address, USDC: USDC.address, USD1: USD1.address, BNB: 'native' };
  return new Map(Object.entries(raw).map(([symbol, amount]) => [source[symbol], amount!] as const));
};
const option = (source: PaySourceId, symbol: string, maxIn: bigint, affordable = true) => ({ source, symbol, name: symbol, decimals: 18, maxIn, affordable }) as unknown as PayOption;
const BASE: Parameters<typeof payChoices>[0] = { offered: OFFERED, payable: U, priceRaw: null, askable: true, swaps: true, asked: null, dollarUOnly: false, held: null, short: false, options: [], nativeSymbol: 'BNB' };
const states = (input: Partial<typeof BASE>) => Object.fromEntries(payChoices({ ...BASE, ...input }).map((c) => [c.symbol, c.state]));

test('before a price, every currency Pokter offers can be asked for, and BNB too', () => {
  assert.deepEqual(states({}), { $U: 'ready', USDT: 'ready', USDC: 'ready', USD1: 'ready', BNB: 'ready' });
  /* Test tokens have no price to swap at. */
  assert.deepEqual(states({ swaps: false }), { $U: 'ready', USDT: 'ready', USDC: 'ready', USD1: 'ready' });
});

test('the order never changes with the choice, so nothing moves under the pointer', () => {
  const order = (payable: typeof U) => payChoices({ ...BASE, payable, priceRaw: PRICE, held: held({ U: PRICE, USDT: PRICE }) }).map((c) => c.symbol);
  assert.deepEqual(order(U), order(USDT));
});

test('a wallet that holds the price: other money it holds can still be asked for, and BNB is kept for the fee', () => {
  assert.deepEqual(states({ priceRaw: PRICE, held: held({ U: PRICE, USDT: PRICE, USDC: 1n, USD1: 0n, BNB: PRICE }) }), { $U: 'ready', USDT: 'ready', USDC: 'short', USD1: 'short', BNB: 'fees' });
});

test('a balance that could not be read is not called short', () => {
  const choices = payChoices({ ...BASE, priceRaw: PRICE, held: held({ U: PRICE }) });
  const usdt = choices.find((c) => c.symbol === 'USDT')!;
  assert.deepEqual([usdt.held, usdt.state], [null, 'ready']);
});

test('asked for USDT and answered in $U the wallet holds: USDT is not offered again', () => {
  assert.equal(states({ asked: USDT.address, priceRaw: PRICE, held: held({ U: PRICE, USDT: PRICE }) }).USDT, 'declined');
});

test('a short wallet can choose only what a swap was found for', () => {
  const now = { priceRaw: PRICE, askable: false, short: true, held: held({ U: 0n, USDT: PRICE * 2n, USDC: 0n, USD1: 0n, BNB: E16 }), options: [option(USDT.address, 'USDT', PRICE + E16), option('native', 'BNB', E16, false)] };
  assert.deepEqual(states(now), { $U: 'short', USDT: 'ready', USDC: 'short', USD1: 'short', BNB: 'short' });
});

test('a proposal has fixed the money: nothing else is offered to ask for', () => {
  assert.deepEqual(states({ askable: false, swaps: false }), { $U: 'ready' });
});

test('a passkey wallet that funds $U alone is offered $U, and what it can swap from', () => {
  assert.deepEqual(states({ dollarUOnly: true, swaps: false }), { $U: 'ready' });
  assert.deepEqual(states({ dollarUOnly: true, swaps: false, priceRaw: PRICE, short: true, held: held({ U: 0n, BNB: PRICE }), options: [option('native', 'BNB', E16)] }), { $U: 'short', BNB: 'ready' });
});

test('the choice shown is the money that will leave the wallet, whatever was picked', () => {
  const at = (over: Partial<Parameters<typeof payingSource>[0]>) => payingSource({ pick: null, payable: U, settled: true, short: false, chosen: null, ...over });
  assert.equal(at({ pick: USDT.address, settled: false }), USDT.address, 'until it is settled, the pick');
  assert.equal(at({ settled: false }), U.address);
  assert.equal(at({ pick: USDT.address }), U.address, 'the agent signed in $U and the wallet holds it');
  assert.equal(at({ pick: USDC.address, short: true, chosen: { source: USDT.address } }), USDT.address, 'the swap the payment is built from');
  assert.equal(at({ pick: USDT.address, short: true }), U.address, 'no swap found: what is still owed');
});

test('an agreed amount stands while it still covers the swap, and never for another price or other money', () => {
  const agreed = { source: 'native' as const, maxIn: 10_000n, requiredRaw: PRICE };
  const now = (maxIn: bigint, source: PaySourceId = 'native') => ({ source, maxIn });
  assert.equal(agreementHolds(agreed, now(10_000n), PRICE), true);
  assert.equal(agreementHolds(agreed, now(9_000n), PRICE), true, 'cheaper now');
  assert.equal(agreementHolds(agreed, now(10_100n), PRICE), true, 'within the margin the ceiling already holds');
  assert.equal(agreementHolds(agreed, now(10_101n), PRICE), false);
  assert.equal(agreementHolds(agreed, now(10_000n), PRICE + 1n), false, 'another price');
  assert.equal(agreementHolds(agreed, now(10_000n, USDT.address), PRICE), false, 'other money');
  assert.equal(agreementHolds(null, now(10_000n), PRICE), false);
  assert.equal(agreementHolds(agreed, null, PRICE), false);
});

test('what will be paid, in words: exact when the wallet holds it, at most when a swap comes first', () => {
  assert.deepEqual(paymentWords({ payable: USDT, requiredRaw: PRICE, swap: null }), { total: '0.05 USDT', atMost: false });
  const swap = { source: USDT.address, decimals: 18, symbol: 'USDT', maxIn: 505n * 10n ** 14n };
  assert.deepEqual(paymentWords({ payable: U, requiredRaw: PRICE, swap: { ...swap, missingRaw: PRICE } }), { total: '0.0505 USDT', atMost: true });
  /* Part of it already held: that part is spent too, and both are named. */
  assert.deepEqual(paymentWords({ payable: U, requiredRaw: PRICE, swap: { ...swap, missingRaw: 2n * E16, maxIn: 202n * 10n ** 14n } }), { total: '0.03 $U + 0.0202 USDT', atMost: true });
});

test('balances: what was read is kept, and what failed is left out, never zero', async () => {
  const read = {
    readContract: async ({ address }: { address: string }) => {
      if (address === USDC.address) throw new Error('fetch failed');
      return address === U.address ? 7n : 0n;
    },
    getBalance: async () => 9n,
  };
  const balances = await readHeld(read as never, U.address, [U, USDT, USDC]);
  assert.deepEqual([...balances], [[U.address, 7n], [USDT.address, 0n], ['native', 9n]]);
});
