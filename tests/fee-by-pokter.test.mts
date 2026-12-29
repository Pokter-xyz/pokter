import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseEther } from 'viem';

import { pokterCoversFee, type FeeCase } from '../src/lib/wallet/fee-by-pokter';

const short: FeeCase = { wallet: 'device', sponsored: true, paysInU: true, gasLow: true, native: 0n };
const covers = (over: Partial<FeeCase> = {}) => pokterCoversFee({ ...short, ...over });

test('Pokter covers a passkey wallet that is short of the fee for a $U hire', () => {
  assert.equal(covers(), true);
  assert.equal(covers({ native: parseEther('0.0005') }), true);
});

test('it covers no other wallet, no other money, and nothing while the top-up wallet is out', () => {
  assert.equal(covers({ wallet: 'other' }), false);
  assert.equal(covers({ paysInU: false }), false);
  assert.equal(covers({ sponsored: false }), false);
  assert.equal(covers({ wallet: 'older', sponsored: false }), false);
});

test('a wallet that can pay pays, and nothing is promised on a balance nobody has read', () => {
  assert.equal(covers({ gasLow: false, native: parseEther('0.1') }), false);
  assert.equal(covers({ gasLow: false, native: undefined }), false);
  /* The server leaves this one alone, so when fees rise past it the page must not promise a top-up. */
  assert.equal(covers({ gasLow: true, native: parseEther('0.002') }), false);
});
