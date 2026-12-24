import assert from 'node:assert/strict';
import test from 'node:test';

import { budgetForSignedPrice, checkoutAction, type CheckoutState } from '../src/lib/hire/checkout';

/*
 * The one button on the checkout: what it says at each point of a hire, and
 * what it says is in the way when it cannot be pressed.
 */

const READY: CheckoutState = {
  agentName: 'Touchstone',
  networkLabel: 'BNB Chain',
  testnet: false,
  signsPrice: true,
  briefProblem: null,
  request: 'complete',
  asking: false,
  refused: false,
  outdated: false,
  priced: true,
  unpayable: null,
  wallet: 'ready',
  held: false,
  paying: false,
  cover: 'yes',
  cost: '0.05 USDT',
  ticksLeft: 0,
  ticks: 2,
  reviewWindow: '7 days',
};
const at = (state: Partial<CheckoutState>) => checkoutAction({ ...READY, ...state });
const unpriced = (state: Partial<CheckoutState> = {}) => at({ priced: false, request: 'none', ...state });

test('from an empty page to a payment, the button names the next thing each time', () => {
  const walk: Array<[Partial<CheckoutState>, string, boolean]> = [
    [{ priced: false, request: 'none', briefProblem: '' }, 'Get the price', true],
    [{ priced: false, request: 'none' }, 'Get the price', false],
    [{ priced: false, request: 'none', asking: true }, 'Asking Touchstone', true],
    [{ wallet: 'none', ticksLeft: 2 }, 'Connect wallet', false],
    [{ wallet: 'wrong-network', ticksLeft: 2 }, 'Switch to BNB Chain', false],
    [{ ticksLeft: 2 }, 'Pay 0.05 USDT', true],
    [{}, 'Pay 0.05 USDT', false],
    [{ paying: true }, 'Paying', true],
  ];
  for (const [state, label, disabled] of walk) assert.deepEqual([at(state).label, at(state).disabled], [label, disabled], JSON.stringify(state));
});

test('when it cannot be pressed, it says why and points at the part of the page that fixes it', () => {
  const blocked: Array<[Partial<CheckoutState>, string, string | null]> = [
    [{ priced: false, briefProblem: '' }, 'Write what you need first.', 'brief'],
    [{ priced: false, briefProblem: 'Say a little more about what you need.' }, 'Say a little more about what you need.', 'brief'],
    [{ priced: false, request: 'missing' }, 'Touchstone needs one more thing from you.', 'request'],
    [{ priced: false, request: 'misfit' }, 'One value does not fit what the agent asked for.', 'request'],
    [{ unpayable: { hint: 'This price cannot be paid from here. See why.', look: 'pay' } }, 'This price cannot be paid from here. See why.', 'pay'],
    [{ held: true }, 'An earlier payment from this wallet has to be settled first.', 'notices'],
    [{ cover: 'checking' }, 'Checking what this wallet can pay with.', null],
    [{ cover: 'unknown' }, 'Pokter could not read what this wallet can pay with.', 'pay'],
    [{ cover: 'no' }, 'Nothing in this wallet covers it yet.', 'pay'],
    [{ ticksLeft: 2 }, 'Tick both boxes to pay.', 'check'],
    [{ ticksLeft: 1 }, 'One box left to tick.', 'check'],
    [{ ticks: 3, ticksLeft: 3 }, 'Tick all three boxes to pay.', 'check'],
    [{ ticks: 3, ticksLeft: 2 }, 'Two boxes left to tick.', 'check'],
    [{ ticks: 4, ticksLeft: 4 }, 'Tick all four boxes to pay.', 'check'],
    [{ ticks: 4, ticksLeft: 3 }, 'Three boxes left to tick.', 'check'],
  ];
  for (const [state, hint, look] of blocked) {
    const action = at(state);
    assert.deepEqual([action.disabled, action.hint, action.look], [true, hint, look], JSON.stringify(state));
  }
});

test('nothing missing on the brief is hidden behind the wallet: no wallet is asked for before there is a price', () => {
  for (const wallet of ['none', 'wrong-network', 'needs-browser-wallet', 'ready'] as const) assert.equal(unpriced({ wallet }).does, 'price', wallet);
});

test('an earlier payment, a wallet that cannot cover it and a missing tick each hold a payment shut', () => {
  for (const state of [{ held: true }, { cover: 'checking' }, { cover: 'unknown' }, { cover: 'no' }, { ticksLeft: 1 }, { paying: true }, { unpayable: { hint: 'x', look: 'pay' } }] as const) {
    assert.equal(at(state).disabled, true, JSON.stringify(state));
  }
  assert.equal(at({}).disabled, false);
});

test('a refusal and an edit are asked about again, in their own words', () => {
  assert.equal(unpriced({ refused: true }).label, 'Ask again');
  assert.deepEqual([unpriced({ outdated: true }).label, unpriced({ outdated: true }).disabled], ['Get a new price', false]);
  /* An agent that signs no price is asked whether it can use the brief. */
  assert.equal(unpriced({ signsPrice: false }).label, 'Check the brief');
});

test('under the pay button: when the agent is paid, and that test tokens are test tokens', () => {
  assert.equal(at({}).hint, 'Held in escrow. Paid to Touchstone 7 days after it delivers.');
  assert.equal(at({ testnet: true, reviewWindow: '15 minutes' }).hint, 'Test tokens, held in escrow. Paid to Touchstone 15 minutes after it delivers.');
  assert.match(at({ reviewWindow: null }).hint, /once it has delivered and the review window has passed\.$/);
});

test('a signed price is paid as signed: rounded up past six decimals, never under, never below the least Pokter funds', () => {
  assert.equal(budgetForSignedPrice('100000000000000000'), 0.1);
  assert.equal(budgetForSignedPrice(1234567n * 10n ** 12n), 1.234567);
  assert.equal(budgetForSignedPrice(1234567n * 10n ** 12n + 1n), 1.234568);
  assert.equal(budgetForSignedPrice(10n ** 15n), 0.01);
  assert.equal(budgetForSignedPrice(10n ** 40n), 1_000_000);
});
