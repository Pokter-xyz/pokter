import assert from 'node:assert/strict';
import test from 'node:test';

import { brinkwatchReport, readBrief, statusFor } from '../src/lib/house/agents/brinkwatch-report';

/* The report is a union (no debt, or a full reading); tests read the full one. */
type Full = {
  status: string;
  summary: string;
  restore: { repay_usd: number; or_add_weighted_collateral_usd: number };
  liquidation: { all_collateral_drop_pct: number | null; assumption: string; per_asset: Record<string, { liquidates_alone: boolean; price_drop_pct?: number; note?: string }> };
};
const full = (value: unknown) => value as Full;

const base = { account: '0x1', block: '1', blockTime: '2026-10-15T00:00:00.000Z', borrowLimitRatio: 1.2, liquidatable: false, target: 1.5 };

test('repay, added collateral and liquidation drops follow from HF = W / D', () => {
  // W = 10,000 × 0.8 + 5,000 × 0.8 = 12,000; D = 10,000; HF = 1.2.
  const report = full(brinkwatchReport({ ...base, healthFactor: 1.2, collateral: { BNB: { amount: 10_000, liqThreshold: 0.8 }, BTC: { amount: 5_000, liqThreshold: 0.8 } }, debt: { USDT: 10_000 } }));
  assert.equal(report.status, 'watch');
  assert.equal(report.restore.repay_usd, 2_000); // 10,000 − 12,000 / 1.5
  assert.equal(report.restore.or_add_weighted_collateral_usd, 3_000); // 1.5 × 10,000 − 12,000
  assert.equal(report.liquidation.all_collateral_drop_pct, 16.7); // 1 − 1 / 1.2
  assert.equal(report.liquidation.per_asset.BNB.price_drop_pct, 25); // (12,000 − 10,000) / 8,000
  assert.equal(report.liquidation.per_asset.BTC.price_drop_pct, 50); // (12,000 − 10,000) / 4,000
  assert.match(report.liquidation.assumption, /stablecoins/);
});

test('an asset whose loss alone cannot liquidate says so', () => {
  const report = full(brinkwatchReport({ ...base, healthFactor: 3, collateral: { BNB: { amount: 30_000, liqThreshold: 0.5 }, ETH: { amount: 3_000, liqThreshold: 0.5 } }, debt: { USDT: 5_500 } }));
  assert.equal(report.liquidation.per_asset.ETH.liquidates_alone, false);
  assert.equal(report.restore.repay_usd, 0);
});

test('volatile debt is flagged as approximate; no debt is a plain answer', () => {
  const volatile = full(brinkwatchReport({ ...base, healthFactor: 1.3, collateral: { BTC: { amount: 13_000, liqThreshold: 1 } }, debt: { ETH: 10_000 } }));
  assert.match(volatile.liquidation.assumption, /ETH, which moves too/);
  const none = full(brinkwatchReport({ ...base, healthFactor: null, collateral: {}, debt: {} }));
  assert.equal(none.status, 'no-debt');
  assert.match(none.summary, /No Venus Core Pool position/);
});

test('statuses and brief reading', () => {
  assert.deepEqual([0.99, 1.05, 1.3, 2].map(statusFor), ['liquidatable', 'at-risk', 'watch', 'comfortable']);
  const wallet = '0x54c06cC2623aAA2Dcc38B17fA07aD2e99b363C90';
  assert.deepEqual(readBrief(`Venus health factor for ${wallet} and the repay that restores 1.3`), { account: wallet, target: 1.3 });
  assert.deepEqual(readBrief(`Check ${wallet}`), { account: wallet, target: 1.5 });
  assert.equal(readBrief('Check my position target 9').target, 1.5); // out of range falls back
  assert.equal(readBrief('no address here').account, null);
});

test('dust in a volatile asset does not make the reading approximate', () => {
  const report = full(brinkwatchReport({ ...base, healthFactor: 1.99, collateral: { XRP: { amount: 274_588, liqThreshold: 0.65 } }, debt: { USDT: 88_690, USDC: 35_312, BTC: 6.93 } }));
  assert.match(report.liquidation.assumption, /stablecoins/);
});

test('the report answers the exact shape its brief asks for', () => {
  /*
   * The brief says: Reply with JSON only: {"health_factor": number or null
   * when there is no debt, "liquidatable": boolean}. The report returned
   * `status` and no `liquidatable`, so a caller reading the promised shape
   * found the field missing — and the first paid correctness check passed
   * only because the judge treats an unstated liquidation as not
   * contradicting Venus.
   */
  const safe = brinkwatchReport({ ...base, healthFactor: 2.0686, collateral: { BNB: { amount: 10_000, liqThreshold: 0.8 } }, debt: { USDT: 3_867 } });
  assert.equal(safe.liquidatable, false);
  assert.equal(typeof safe.health_factor, 'number');

  // Venus's own shortfall, not a re-derivation from the health factor here.
  const under = brinkwatchReport({ ...base, liquidatable: true, healthFactor: 0.94, collateral: { BNB: { amount: 10_000, liqThreshold: 0.8 } }, debt: { USDT: 8_500 } });
  assert.equal(under.liquidatable, true);
  assert.equal(under.status, 'liquidatable');

  // A position with no debt cannot be liquidated, and still says so.
  const none = brinkwatchReport({ ...base, healthFactor: null, collateral: {}, debt: {} });
  assert.equal(none.liquidatable, false);
  assert.equal(none.health_factor, null);
});

test('an asset that is both collateral and debt cannot liquidate the loan by falling', () => {
  // 150.69 × 0.8 = 120.55 of BNB against 92.78 of BNB: both sides move together at any price.
  const report = full(brinkwatchReport({ ...base, healthFactor: 1.2993, collateral: { BNB: { amount: 150.69, liqThreshold: 0.8 } }, debt: { BNB: 92.78 } }));
  assert.equal(report.liquidation.all_collateral_drop_pct, null);
  assert.equal(report.liquidation.per_asset.BNB.liquidates_alone, false);
  assert.equal(report.liquidation.per_asset.BNB.price_drop_pct, undefined);
  assert.match(report.liquidation.per_asset.BNB.note!, /BNB debt falls with it/);
  assert.match(report.summary, /Falling prices alone would not liquidate it/);
  assert.match(report.summary, /Interest/);
  assert.doesNotMatch(report.summary, /if all collateral falls/);
  assert.match(report.liquidation.assumption, /BNB is both collateral and debt/);
  // The repair amounts do not depend on which way the price goes.
  assert.equal(report.restore.repay_usd, 12.41); // 92.78 − 120.552 / 1.5
});

test('with a shared asset and other debt, only the difference counts, and the fall reported reaches 1', () => {
  // W = 8,000 BNB + 8,000 BTC = 16,000; D = 4,000 BNB + 8,000 USDT = 12,000.
  const report = full(brinkwatchReport({ ...base, healthFactor: 16_000 / 12_000, collateral: { BNB: { amount: 10_000, liqThreshold: 0.8 }, BTC: { amount: 10_000, liqThreshold: 0.8 } }, debt: { BNB: 4_000, USDT: 8_000 } }));
  // BNB alone never does it: net 4,000 against a 4,000 cushion. BTC does at 50%.
  assert.equal(report.liquidation.per_asset.BNB.liquidates_alone, false);
  assert.equal(report.liquidation.per_asset.BTC.price_drop_pct, 50);
  // Together: (16,000 − 12,000) / (16,000 − 4,000). At that fall both sides are 10,666.67.
  assert.equal(report.liquidation.all_collateral_drop_pct, 33.3);
  assert.ok(Math.abs(16_000 * (2 / 3) - (4_000 * (2 / 3) + 8_000)) < 1e-9);
  assert.match(report.liquidation.assumption, /BNB is both collateral and debt/);
  assert.match(report.liquidation.assumption, /stablecoins/);
  assert.match(report.summary, /33\.3% together/);
});

test('a little collateral in the owed asset does not hide the risk in the rest', () => {
  /*
   * A real position on 24 Dec 2026: 12 USD of USDT supplied against 41,885
   * USDT owed, with the rest of the collateral in BTC, ETH and BNB. Letting
   * the whole debt fall with that 12 USD would call a loan at 1.42 safe.
   */
  const report = full(brinkwatchReport({ ...base, healthFactor: 1.4326, collateral: { BTC: { amount: 75_000, liqThreshold: 0.8 }, USDT: { amount: 12, liqThreshold: 0.8 } }, debt: { USDT: 41_885 } }));
  assert.equal(report.liquidation.all_collateral_drop_pct, 30.2);
  assert.equal(report.liquidation.per_asset.USDT.liquidates_alone, false);
  assert.equal(report.liquidation.assumption, 'Debt is in stablecoins and its price is held at its oracle value.');
  assert.doesNotMatch(report.summary, /both sides/);
});

test('wrapped BNB is BNB; a staked version is not, and the answer says what its fall means', () => {
  const wrapped = full(brinkwatchReport({ ...base, healthFactor: 1.6, collateral: { BNB: { amount: 1_000, liqThreshold: 0.8 } }, debt: { WBNB: 500 } }));
  assert.equal(wrapped.liquidation.all_collateral_drop_pct, null);
  assert.equal(wrapped.liquidation.per_asset.BNB.liquidates_alone, false);

  // slisBNB can lose its peg to BNB, so the distance stands, measured against BNB.
  const staked = full(brinkwatchReport({ ...base, healthFactor: 1.6, collateral: { slisBNB: { amount: 1_000, liqThreshold: 0.8 } }, debt: { BNB: 500 } }));
  assert.equal(staked.liquidation.all_collateral_drop_pct, 37.5);
  assert.equal(staked.liquidation.per_asset.slisBNB.price_drop_pct, 37.5);
  assert.match(staked.liquidation.assumption, /slisBNB and BNB move together/);
});

test('a loan already under water, and collateral that counts for nothing, are reported as they are', () => {
  const under = full(brinkwatchReport({ ...base, liquidatable: true, healthFactor: 0.8, collateral: { BNB: { amount: 1_000, liqThreshold: 0.8 } }, debt: { BNB: 1_000 } }));
  assert.equal(under.liquidation.all_collateral_drop_pct, 0);
  assert.equal(under.liquidation.per_asset.BNB.price_drop_pct, 0);
  assert.match(under.summary, /Liquidatable now/);

  // A market with no liquidation threshold adds nothing, so its fall cannot matter.
  const idle = full(brinkwatchReport({ ...base, healthFactor: 2, collateral: { BTC: { amount: 1_000, liqThreshold: 0.8 }, OLD: { amount: 50, liqThreshold: 0 } }, debt: { USDT: 400 } }));
  assert.equal(idle.liquidation.per_asset.OLD.liquidates_alone, false);
  assert.equal(idle.liquidation.per_asset.BTC.price_drop_pct, 50);
});
