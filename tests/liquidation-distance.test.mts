import assert from 'node:assert/strict';
import test from 'node:test';

import { assetOf, collateralFall, marketFall, type LoanSides } from '../src/lib/assay/liquidation-distance';

/*
 * The distances are held to a repricing that does not use their formula:
 * lower the prices by the stated fall and count both sides again.
 */

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Health factor after each asset's price falls by its own fraction, on collateral and debt alike. */
function healthAfter(loan: LoanSides, fall: (asset: string) => number): number {
  const weighted = sum(Object.entries(loan.collateral).map(([symbol, leg]) => leg.amount * leg.liqThreshold * (1 - fall(assetOf(symbol)))));
  const owed = sum(Object.entries(loan.debt).map(([symbol, usd]) => usd * (1 - fall(assetOf(symbol)))));
  return weighted / owed;
}

/** Assets supplied, at their thresholds, for more than is owed in them. */
const heldOnBalance = (loan: LoanSides) => (asset: string) =>
  sum(Object.entries(loan.collateral).filter(([s]) => assetOf(s) === asset).map(([, leg]) => leg.amount * leg.liqThreshold)) >
  sum(Object.entries(loan.debt).filter(([s]) => assetOf(s) === asset).map(([, usd]) => usd));

/** Repeatable loans across two to five markets, some assets on both sides. */
function* loans(count: number): Generator<LoanSides> {
  let seed = 20261224;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const markets = ['BNB', 'WBNB', 'BTC', 'ETH', 'USDT', 'USDC', 'slisBNB'];
  for (let i = 0; i < count; i += 1) {
    const loan: LoanSides = { collateral: {}, debt: {} };
    for (const market of markets) {
      if (next() < 0.45) loan.collateral[market] = { amount: 10 ** (1 + next() * 5), liqThreshold: 0.5 + next() * 0.4 };
      if (next() < 0.35) loan.debt[market] = 10 ** (1 + next() * 4);
    }
    if (Object.keys(loan.collateral).length && Object.keys(loan.debt).length && healthAfter(loan, () => 0) > 1.001) yield loan;
  }
}

test('at the stated fall the loan sits on the line, and with no stated fall it never reaches it', () => {
  let reached = 0;
  let never = 0;
  for (const loan of loans(4_000)) {
    const health = healthAfter(loan, () => 0);
    const held = heldOnBalance(loan);
    const together = collateralFall(health, loan);
    if (together === null) {
      never += 1;
      // Down to a twentieth of a percent of the price, every step stays above the line.
      for (const step of [0.1, 0.5, 0.9, 0.999]) assert.ok(healthAfter(loan, (asset) => (held(asset) ? step : 0)) > 1);
    } else {
      reached += 1;
      assert.ok(Math.abs(healthAfter(loan, (asset) => (held(asset) ? together : 0)) - 1) < 1e-6);
    }
    for (const symbol of Object.keys(loan.collateral)) {
      const alone = marketFall(symbol, health, loan);
      const falls = (step: number) => healthAfter(loan, (asset) => (asset === assetOf(symbol) ? step : 0));
      if (alone === null) for (const step of [0.1, 0.5, 0.9, 0.999]) assert.ok(falls(step) > 1);
      else assert.ok(Math.abs(falls(alone) - 1) < 1e-6);
    }
  }
  assert.ok(reached > 100 && never > 20, `both cases are exercised: ${reached} reached, ${never} never`);
});

test('with nothing on both sides the distance is one minus the reciprocal of the health factor', () => {
  const loan: LoanSides = { collateral: { BTC: { amount: 10_000, liqThreshold: 0.8 } }, debt: { USDT: 5_000 } };
  assert.equal(collateralFall(1.6, loan), 1 - 1 / 1.6);
  assert.equal(collateralFall(0.9, loan), 0);
  assert.equal(marketFall('BTC', 1.6, loan), 0.375);
});
