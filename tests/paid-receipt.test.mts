import assert from 'node:assert/strict';
import test from 'node:test';

import type { HiredJob } from '../src/lib/erc8183/types';
import { paidReceipt } from '../src/lib/hire/paid-receipt';
import type { PayOption } from '../src/lib/hire/pay-with';

/*
 * The receipt after paying. It states what the escrow holds for this job,
 * whatever the form on the same page has moved on to.
 */

const USDT = '0x55d398326f99059fF775485246999027B3197955';
const U = '0xcE24439F2D9C6a2289F741120FE202248B666666';
const JOB = { jobId: '57305', chainId: 56, agentChainId: 56, agentTokenId: '374115', agentName: 'Touchstone', task: 'Is this token safe?', budgetRaw: '50000000000000000', paymentToken: U } as unknown as HiredJob;
const SWAP = { source: USDT, symbol: 'USDT', maxIn: 505n * 10n ** 14n } as unknown as PayOption;
const FORM = { agent: { chainId: 56, tokenId: '374115' }, task: 'Is this token safe?', swap: null };

test('the amount is the job’s own, in the money the escrow holds', () => {
  assert.equal(paidReceipt(JOB, FORM).amount, '0.05 $U');
  assert.match(paidReceipt({ ...JOB, paymentToken: USDT }, FORM).amount, /^0\.05 .*USDT$/);
  /* Not read yet is said, never called $U. */
  assert.match(paidReceipt({ ...JOB, paymentToken: null }, FORM).amount, /currency not yet read/);
});

test('the swap shown is the one this hire began with', () => {
  assert.equal(paidReceipt(JOB, { ...FORM, swap: SWAP }).swap, SWAP);
  assert.equal(paidReceipt(JOB, FORM).swap, null);
});

test('an earlier job finished from this page takes nothing from the form: not its swap, not its terms', () => {
  const earlier = paidReceipt({ ...JOB, task: 'Check my loan' }, { ...FORM, swap: SWAP });
  assert.deepEqual([earlier.sameAgent, earlier.fromForm, earlier.swap], [true, false, null]);
  const another = paidReceipt({ ...JOB, agentTokenId: '374107', agentName: 'Brinkwatch' }, { ...FORM, swap: SWAP });
  assert.deepEqual([another.sameAgent, another.fromForm, another.swap], [false, false, null]);
});
