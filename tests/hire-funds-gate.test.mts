import assert from 'node:assert/strict';
import { parseUnits } from 'viem';
import test from 'node:test';

import { fundsVerdict, gasNeeded, HIRE_GAS_UNITS } from '../src/lib/board/hire-funds';
import { GAS_PRICE_MARGIN } from '../src/lib/wallet/network-fee';
import { hireShortReply } from '../src/lib/board/hire-reply';

/*
 * A holder is told they cannot pay before any call goes out.
 *
 * Every call before funding succeeds on a balance of zero — an ERC-20
 * approve included — so without this a wallet holding none of the token
 * confirms four transactions and learns at the fifth that it was never
 * able to fund the job.
 */

const USDT = { decimals: 18, symbol: 'USDT' };
const usdt = (whole: string) => parseUnits(whole, 18);
/* 0.05 gwei, as BNB Chain charges. */
const GAS = 50_000_000n;

function held(over: { token?: bigint; bnb?: bigint; gasPrice?: bigint } = {}) {
  return { token: over.token ?? usdt('10'), bnb: over.bnb ?? parseUnits('1', 18), gasPrice: over.gasPrice ?? GAS };
}

test('a wallet holding the price and the gas may start', () => {
  const verdict = fundsVerdict(held(), { price: usdt('0.05'), ...USDT });
  assert.deepEqual(verdict, { ok: true });
});

test('exactly the price is enough: the check is short, not under', () => {
  assert.deepEqual(fundsVerdict(held({ token: usdt('0.05') }), { price: usdt('0.05'), ...USDT }), { ok: true });
  const under = fundsVerdict(held({ token: usdt('0.05') - 1n }), { price: usdt('0.05'), ...USDT });
  assert.equal(under.ok, false);
});

test('holding none of the token reports the price, the holding and the difference', () => {
  const verdict = fundsVerdict(held({ token: 0n }), { price: usdt('0.05'), ...USDT });
  assert.equal(verdict.ok, false);
  assert.ok(!verdict.ok && verdict.token);
  assert.deepEqual(!verdict.ok && verdict.token, { short: '0.05', held: '0', price: '0.05', symbol: 'USDT' });
  assert.equal(!verdict.ok && verdict.gas, undefined, 'a wallet with plenty of BNB is not told it is short of gas');
  assert.equal(!verdict.ok && verdict.gasBudget, '0.00015', 'but it is told what the calls will cost, so a swap keeps enough back');
});

test('part of the price is short by the difference only', () => {
  const verdict = fundsVerdict(held({ token: usdt('0.02') }), { price: usdt('0.05'), ...USDT });
  assert.equal(!verdict.ok && verdict.token?.short, '0.03');
  assert.equal(!verdict.ok && verdict.token?.held, '0.02');
});

test('gas is judged against the live gas price, so a cheap chain does not block a small wallet', () => {
  /* The wallet the holders actually have: $0.50 of BNB and the token in hand. */
  const small = held({ token: usdt('0.05'), bnb: parseUnits('0.00111', 18) });
  assert.deepEqual(fundsVerdict(small, { price: usdt('0.05'), ...USDT }), { ok: true });

  /* The same wallet when gas is twenty times dearer: now it genuinely cannot finish. */
  const dear = fundsVerdict({ ...small, gasPrice: GAS * 20n }, { price: usdt('0.05'), ...USDT });
  assert.equal(dear.ok, false);
  assert.ok(!dear.ok && dear.gas, 'the shortfall is gas');
  assert.equal(!dear.ok && dear.token, undefined, 'and not the token, which it holds');
});

test('both shortfalls are reported together, so a holder is not sent away twice', () => {
  const verdict = fundsVerdict(held({ token: 0n, bnb: 0n }), { price: usdt('0.05'), ...USDT });
  assert.ok(!verdict.ok && verdict.token && verdict.gas);
});

test('the gas requirement carries a margin, because the calls are sent minutes apart', () => {
  assert.equal(gasNeeded(GAS), HIRE_GAS_UNITS * GAS * GAS_PRICE_MARGIN);
  assert.ok(GAS_PRICE_MARGIN > 1n, 'a hire that passed the check should survive a rise in gas');
});

/* What the holder reads. */

const choice = { bidId: 'b1', agentName: 'Touchstone by Pokter', price: '0.05 USDT' };

test('the reply says nothing was sent, names both sides of the gap, and asks before swapping', () => {
  const text = hireShortReply({
    origin: 'https://pokter.xyz',
    wallet: '0xWALLET',
    choice,
    verdict: { gasBudget: '0.00015', token: { short: '0.05', held: '0', price: '0.05', symbol: 'USDT' } },
  });

  assert.match(text, /Nothing was sent\./);
  assert.match(text, /holds 0 USDT/);
  assert.match(text, /0\.05 USDT short/);
  assert.match(text, /ask/i, 'the holder decides whether to swap');
  assert.match(text, /never swap more than the hire needs/i);
  assert.ok(text.includes('https://pokter.xyz/board/hire.txt?wallet=0xWALLET&proposal=b1'), 'the way back in');
});

test('the reply never names a router or builds a trade: the swap is the wallet own skill', () => {
  const text = hireShortReply({
    origin: 'https://pokter.xyz',
    wallet: '0xWALLET',
    choice,
    verdict: { gasBudget: '0.00015', token: { short: '0.05', held: '0', price: '0.05', symbol: 'USDT' } },
  });

  /*
   * The prompt's protection is a two-address whitelist. A swap call Pokter
   * built would need a third address trusted in advance, so this answer
   * gives no call and no address at all.
   */
  assert.equal(/Input data:/.test(text), false, 'no call to send');
  assert.equal(/0x[0-9a-fA-F]{40}/.test(text.replace(/0xWALLET/g, '')), false, 'no contract address of any kind');
  assert.match(text, /this wallet's own swap/);
});

test('a gas shortfall says gas cannot be paid in the token', () => {
  const text = hireShortReply({
    origin: 'https://pokter.xyz',
    wallet: '0xWALLET',
    choice,
    verdict: { gasBudget: '0.0005', gas: { short: '0.0004', held: '0.0001', need: '0.0005' } },
  });
  assert.match(text, /0\.0005 BNB for gas/);
  assert.match(text, /cannot be paid in the token/);
});

test('a token shortfall says how much BNB to keep back, so the swap does not create a gas shortfall', () => {
  /* Measured on a real poster: $0.10 of BNB, no USDT. Swapping for the price would leave too little for the calls. */
  const text = hireShortReply({
    origin: 'https://pokter.xyz',
    wallet: '0xWALLET',
    choice,
    verdict: { gasBudget: '0.00015', token: { short: '0.05', held: '0', price: '0.05', symbol: 'USDT' } },
  });
  assert.match(text, /must still hold 0\.00015 BNB after the swap/);
  assert.match(text, /needs to put more into the wallet rather than swap/);
});
