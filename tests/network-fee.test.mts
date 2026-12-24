import assert from 'node:assert/strict';
import test from 'node:test';

import { formatEther, parseEther, parseGwei } from 'viem';

import { feeCover, feeLabel, nativeHeldLabel, networkFeeMinimum, readNetworkFeeMinimum, UNPRICED_MINIMUM } from '../src/lib/wallet/network-fee';

/* Read from public nodes on 24 December 2026: 0.05 gwei on BNB Chain, 0.1 on its testnet. */
const MAINNET = parseGwei('0.05');
const TESTNET = parseGwei('0.1');

test('the limit follows the network’s price, and is far under the old fixed 0.002', () => {
  assert.equal(formatEther(networkFeeMinimum(MAINNET)!), '0.00045');
  assert.equal(formatEther(networkFeeMinimum(TESTNET)!), '0.0009');
  assert.equal(networkFeeMinimum(MAINNET * 100n), networkFeeMinimum(MAINNET)! * 100n, 'and it rises with it');
});

test('a wallet that passes can pay for the most expensive hire measured, at three times today’s price', () => {
  /* The longest brief with a swap before it, on a fork of BNB Chain; and job 57167, the most of any funded hire, with the 30% the wallet is asked for over it. */
  for (const gas of [2_521_861n, (1_529_928n * 13n) / 10n]) assert.ok(networkFeeMinimum(MAINNET)! >= gas * MAINNET * 3n);
});

test('0.0019 BNB covers a hire, which the fixed limit denied', () => {
  assert.equal(feeCover(parseEther('0.0019'), networkFeeMinimum(MAINNET)), 'enough');
  assert.equal(feeCover(parseEther('0.00045'), networkFeeMinimum(MAINNET)), 'enough');
  assert.equal(feeCover(parseEther('0.00045') - 1n, networkFeeMinimum(MAINNET)), 'low');
  assert.equal(feeCover(0n, networkFeeMinimum(MAINNET)), 'low');
});

test('with no price, a small balance is unknown, never low, and a large one is still enough', () => {
  for (const price of [null, undefined, 0n]) assert.equal(networkFeeMinimum(price), null);
  assert.equal(feeCover(parseEther('0.0019'), null), 'unknown');
  assert.equal(feeCover(UNPRICED_MINIMUM, null), 'enough');
  assert.equal(feeCover(undefined, networkFeeMinimum(MAINNET)), 'unknown', 'nor is a balance that was not read');
  assert.equal(feeCover(null, null), 'unknown');
});

test('a check that must answer falls back to the high limit when the node will not give a price', async () => {
  assert.equal(await readNetworkFeeMinimum({ getGasPrice: async () => MAINNET }), networkFeeMinimum(MAINNET));
  assert.equal(await readNetworkFeeMinimum({ getGasPrice: async () => { throw new Error('429'); } }), UNPRICED_MINIMUM);
});

test('the amount to hold is rounded up and the amount held down, so a short wallet never reads as holding it', () => {
  assert.equal(feeLabel(networkFeeMinimum(MAINNET)!), '0.0005', '0.00045');
  assert.equal(feeLabel(networkFeeMinimum(TESTNET)!), '0.0009');
  assert.equal(nativeHeldLabel(parseEther('0.00039')), '0.0003');
  assert.equal(nativeHeldLabel(parseEther('0.0019')), '0.0019');
  assert.equal(nativeHeldLabel(0n), '0.0000');
});
