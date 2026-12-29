import assert from 'node:assert/strict';
import test from 'node:test';

import { currencyMismatch } from '../src/lib/hire/currency-choice';
import { externalSteps } from '../src/lib/hire/progress-steps';
import { materialQuoteChange } from '../src/lib/hire/quote-change';

/*
 * When the agent signs in other money than it was asked for, or a renewed
 * price differs from the one agreed to. What can be chosen in the first
 * place is in tests/pay-choices.test.mts.
 */

const U56 = '0xcE24439F2D9C6a2289F741120FE202248B666666';
const USDT56 = '0x55d398326f99059fF775485246999027B3197955';
const USDC56 = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';
const E17 = 10n ** 17n;

test('an ignored currency request is named, in the agent’s own money and amount, and nothing is converted', () => {
  assert.deepEqual(currencyMismatch(56, USDC56, { currency: U56, amountRaw: E17.toString() }), { requested: 'Binance-Peg USDC', quoted: '0.1 $U' });
  assert.deepEqual(currencyMismatch(56, U56, { currency: USDT56, amountRaw: (5n * E17).toString() }), { requested: '$U', quoted: '0.5 Binance-Peg USDT' });
  /* Honoured, in any letter case: nothing to decide. */
  assert.equal(currencyMismatch(56, USDC56.toLowerCase(), { currency: USDC56, amountRaw: E17.toString() }), null);
  /* The agent's default sends no request, so whatever it signs is no mismatch. */
  assert.equal(currencyMismatch(56, null, { currency: USDT56, amountRaw: E17.toString() }), null);
  assert.equal(currencyMismatch(56, USDC56, null), null);
});

test('an expired quote: accepting its currency does not carry to a renewal in other money or at another price', () => {
  /* The review quote lapsed and was renewed at funding. The renewal is compared with what was reviewed, as before. */
  const reviewed = { priceRaw: E17.toString(), currency: U56 };
  assert.equal(materialQuoteChange(reviewed as never, { priceRaw: E17.toString(), currency: U56 } as never), null, 'same money and amount: the acceptance still describes it');
  assert.match(materialQuoteChange(reviewed as never, { priceRaw: E17.toString(), currency: USDC56 } as never)!.what, /currency changed/);
  assert.match(materialQuoteChange(reviewed as never, { priceRaw: (2n * E17).toString(), currency: U56 } as never)!.what, /new price/);
});

test('the swap step is listed only for a hire that starts with one, and names both tokens', () => {
  const ids = (swap: Parameters<typeof externalSteps>[0]) => externalSteps(swap).map((s) => s.id);
  assert.deepEqual(ids(null), ['quote', 'connecting', 'creating', 'registering', 'budgeting', 'approving', 'funding', 'confirming']);
  const stable = externalSteps({ from: 'Binance-Peg USDT', to: '$U', fromToken: true });
  assert.deepEqual(stable.map((s) => s.id).slice(0, 4), ['quote', 'connecting', 'swapping', 'creating']);
  assert.equal(stable[2].label, 'Swapping Binance-Peg USDT for $U');
  assert.match(stable[2].hint, /^Two approvals/);
  assert.match(externalSteps({ from: 'BNB', to: 'USDT', fromToken: false })[2].hint, /^One approval/);
  /* A fee Pokter covers comes before the wallet is asked for anything. */
  assert.deepEqual(externalSteps(null, { onePasskeyApproval: true, feeTopUp: true }).map((s) => s.id), ['quote', 'sponsoring', 'connecting', 'creating', 'confirming']);
});
