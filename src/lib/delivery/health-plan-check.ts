import { assetOf } from '@/lib/assay/liquidation-distance';

import { at, check, close, fmt, isObj, num, numAt, pct, strAt, usd, type Obj, type PlanCheck } from './plan-check-kit';

/**
 * A lending health report checked against its own numbers.
 *
 * A health factor is the collateral counted at each market's liquidation
 * threshold over the debt, so a report that lists its markets carries
 * everything needed to recompute it, and the liquidation distance and the
 * repair amounts follow from it in turn. These checks hold the report to
 * that arithmetic. Whether the figures are what Venus held at the block the
 * report names is the chain check's question (`venus-report-check.ts`),
 * which reads the oracle prices, decimals and thresholds itself.
 */

export const HEALTH_METHOD = 'health-plan@2';

interface Market {
  usd: number;
  threshold: number | null;
}

function marketsOf(value: unknown): Market[] | null {
  if (!isObj(value)) return null;
  const markets = Object.values(value)
    .filter(isObj)
    .map((m) => ({ usd: num(m.usd ?? m.value_usd), threshold: num(m.liquidation_threshold ?? m.threshold) }))
    .filter((m): m is Market => m.usd !== null);
  return markets.length ? markets : null;
}

/**
 * The part of each debt covered by weighted collateral in the same asset,
 * from the names the report gives its markets. Null when a shared market
 * has no threshold, so its part cannot be worked out.
 */
function sharedOf(collateral: unknown, debt: unknown): { usd: number; assets: string[] } | null {
  if (!isObj(collateral) || !isObj(debt)) return { usd: 0, assets: [] };
  const total = (side: Obj, read: (m: Obj) => number | null) => {
    const sums = new Map<string, number | null>();
    for (const [symbol, m] of Object.entries(side)) {
      if (!isObj(m)) continue;
      const value = read(m);
      const known = sums.get(assetOf(symbol));
      sums.set(assetOf(symbol), value === null || known === null ? null : (known ?? 0) + value);
    }
    return sums;
  };
  const usdOf = (m: Obj) => num(m.usd ?? m.value_usd);
  const held = total(collateral, (m) => {
    const value = usdOf(m);
    const threshold = num(m.liquidation_threshold ?? m.threshold);
    return value === null || threshold === null ? null : value * threshold;
  });
  let usdShared = 0;
  const assets: string[] = [];
  for (const [asset, owed] of total(debt, usdOf)) {
    const weighted = held.get(asset);
    if (weighted === undefined || owed === 0) continue;
    if (weighted === null || owed === null) return null;
    usdShared += Math.min(weighted, owed);
    if (weighted > 0) assets.push(asset);
  }
  return { usd: usdShared, assets };
}

/**
 * How far collateral can fall: 1 - 1/HF when the debt keeps its price. An
 * asset on both sides moves both, so a report may cancel that part out, and
 * then it can be that no fall gets there at all. Either answers the
 * question; a figure that matches neither does not. A report that gives no
 * distance field at all has made no claim to check.
 */
function distanceCheck(o: Obj, hf: number, owed: number | null): PlanCheck | null {
  const drop = numAt(o, 'liquidation.all_collateral_drop_pct', 'liquidation_drop_pct', 'drop_to_liquidation_pct');
  const givesNone = drop === null && isObj(o.liquidation) && o.liquidation.all_collateral_drop_pct === null;
  if ((drop === null && !givesNone) || hf <= 0) return null;
  const result = (outcome: PlanCheck['outcome'], detail: string) =>
    check(
      'health.distance',
      'The liquidation distance follows',
      'The stated fall in collateral to liquidation against 1 − 1/health factor, which holds when the debt keeps its price, or against the same sum with an asset that is both collateral and debt counted on both sides, within 0.1 points.',
      outcome,
      detail,
    );

  const debtHeld = Math.max(0, 1 - 1 / hf) * 100;
  const stated = (expected: number) => drop !== null && close(expected, drop, 0.1, 0.005);
  const shared = sharedOf(at(o, 'markets.collateral', 'collateral_markets'), at(o, 'markets.debt', 'debt_markets'));
  if (!shared) {
    return stated(debtHeld)
      ? result('passed', `A ${pct(debtHeld)}% fall takes ${fmt(hf)} to 1 if the debt keeps its price, as stated.`)
      : result('not-verified', 'An asset is both collateral and debt, and the report does not give its liquidation threshold.');
  }
  const cushion = owed === null ? 0 : (hf - 1) * owed;
  const exposed = owed === null ? 0 : hf * owed - shared.usd;
  // Null when what is left after cancelling could go to nothing and the loan would still stand.
  const netted = cushion >= exposed * 0.9995 ? null : (cushion / exposed) * 100;
  // A few dollars on both sides change nothing a reader would see.
  const sameEitherWay = netted !== null && Math.abs(netted - debtHeld) < 0.1;
  if (shared.usd <= 0 || owed === null || hf <= 1 || sameEitherWay) {
    if (givesNone) return result('not-verified', `The report gives no distance; a ${pct(debtHeld)}% fall takes ${fmt(hf)} to 1.`);
    return stated(debtHeld)
      ? result('passed', `A ${pct(debtHeld)}% fall takes ${fmt(hf)} to 1, as stated.`)
      : result('failed', `A ${pct(debtHeld)}% fall takes ${fmt(hf)} to 1; the report states ${fmt(drop!)}%.`);
  }

  const names = shared.assets.join(' and ');
  const both = `${names} ${shared.assets.length > 1 ? 'are' : 'is'} on both sides`;
  const counted = `with ${names} counted on both sides`;
  if (givesNone) {
    return netted === null
      ? result('passed', `${both}, and falling prices alone do not take ${fmt(hf)} to 1, as stated.`)
      : result('not-verified', `The report gives no distance; a ${pct(netted)}% fall takes ${fmt(hf)} to 1 ${counted}.`);
  }
  if (netted !== null && stated(netted)) return result('passed', `A ${pct(netted)}% fall takes ${fmt(hf)} to 1 ${counted}, as stated.`);
  if (stated(debtHeld)) return result('passed', `A ${pct(debtHeld)}% fall takes ${fmt(hf)} to 1 if the debt keeps its price, as stated. ${both}, so a real fall would lower the debt too.`);
  return result('failed', `A ${pct(debtHeld)}% fall takes ${fmt(hf)} to 1 if the debt keeps its price, and ${netted === null ? 'no fall does' : `a ${pct(netted)}% fall does`} ${counted}; the report states ${fmt(drop!)}%.`);
}

export function isHealthReport(o: Obj): boolean {
  return numAt(o, 'health_factor', 'healthFactor', 'position.health_factor') !== null;
}

const ADDRESS = /0x[0-9a-fA-F]{40}/g;

export function healthChecks(o: Obj, brief: string | null): PlanCheck[] {
  const hf = numAt(o, 'health_factor', 'healthFactor', 'position.health_factor');
  if (hf === null) return [];
  const checks: PlanCheck[] = [];

  // The wallet: a report on the wrong account is right about nothing the buyer asked.
  const account = strAt(o, 'account', 'wallet', 'address', 'position.account');
  const named = [...new Set((brief?.match(ADDRESS) ?? []).map((a) => a.toLowerCase()))];
  checks.push(
    check(
      'health.subject',
      'Reports on the wallet you named',
      'The account the report is about against the wallet address in the brief.',
      !account || named.length !== 1 ? 'not-verified' : account.toLowerCase() === named[0] ? 'passed' : 'failed',
      !account
        ? 'The report does not name the account it read.'
        : named.length === 0
          ? 'The brief is not shown, or names no wallet.'
          : named.length > 1
            ? 'The brief names more than one address, so which one was meant is not clear.'
            : account.toLowerCase() === named[0]
              ? 'The report is about the wallet the brief named.'
              : `The brief named ${named[0]}; the report is about ${account}.`,
    ),
  );
  const collateral = marketsOf(at(o, 'markets.collateral', 'collateral_markets'));
  const debt = marketsOf(at(o, 'markets.debt', 'debt_markets'));
  const collateralUsd = numAt(o, 'collateral_usd', 'position.collateral_usd');
  const debtUsd = numAt(o, 'debt_usd', 'position.debt_usd');

  // Totals: the markets listed add up to the totals stated.
  if (collateral && debt && collateralUsd !== null && debtUsd !== null) {
    const c = collateral.reduce((sum, m) => sum + m.usd, 0);
    const d = debt.reduce((sum, m) => sum + m.usd, 0);
    const ok = close(c, collateralUsd, 1, 0.005) && close(d, debtUsd, 1, 0.005);
    checks.push(
      check(
        'health.totals',
        'Markets add up to the totals',
        'The collateral and debt listed market by market against the totals the report states, within $1 or 0.5%.',
        ok ? 'passed' : 'failed',
        ok ? `Collateral $${usd(c)} and debt $${usd(d)}, as stated.` : `The markets add up to $${usd(c)} collateral and $${usd(d)} debt; the report states $${usd(collateralUsd)} and $${usd(debtUsd)}.`,
      ),
    );
  }

  // The health factor from the markets and their thresholds.
  const weighted = collateral && collateral.every((m) => m.threshold !== null) ? collateral.reduce((sum, m) => sum + m.usd * m.threshold!, 0) : null;
  const owed = debt ? debt.reduce((sum, m) => sum + m.usd, 0) : debtUsd;
  if (weighted === null || owed === null || owed <= 0) {
    checks.push(
      check(
        'health.follows',
        'The health factor follows from the markets',
        'The health factor against the collateral counted at each market’s liquidation threshold, over the debt.',
        'not-verified',
        owed !== null && owed <= 0 ? 'The report lists no debt, so there is no ratio to recompute.' : 'The report does not list each collateral market with its liquidation threshold.',
      ),
    );
  } else {
    const expected = weighted / owed;
    const ok = close(expected, hf, 0.005, 0.005);
    checks.push(
      check(
        'health.follows',
        'The health factor follows from the markets',
        'The health factor against the collateral counted at each market’s liquidation threshold, over the debt, within 0.005 or 0.5%.',
        ok ? 'passed' : 'failed',
        ok ? `$${usd(weighted)} weighted collateral over $${usd(owed)} debt is ${pct(expected, 4)}, the ${fmt(hf)} stated.` : `$${usd(weighted)} weighted collateral over $${usd(owed)} debt is ${pct(expected, 4)}; the report states ${fmt(hf)}.`,
      ),
    );
  }

  // Liquidatable is the same fact as a health factor below one.
  const liquidatable = at(o, 'liquidatable', 'position.liquidatable');
  if (typeof liquidatable === 'boolean') {
    const ok = liquidatable === hf < 1;
    checks.push(check('health.liquidatable', 'Liquidatable agrees with the health factor', 'The stated liquidatable flag against a health factor below one.', ok ? 'passed' : 'failed', ok ? `${liquidatable ? 'Liquidatable' : 'Not liquidatable'} at ${fmt(hf)}.` : `The report says ${liquidatable ? '' : 'not '}liquidatable at a health factor of ${fmt(hf)}.`));
  }

  const distance = distanceCheck(o, hf, owed);
  if (distance) checks.push(distance);

  // Repairs: repay to the target, or add collateral counted at its threshold.
  const target = numAt(o, 'restore.target_health_factor', 'target_health_factor');
  const repay = numAt(o, 'restore.repay_usd', 'repay_usd');
  const add = numAt(o, 'restore.or_add_weighted_collateral_usd', 'restore.add_weighted_collateral_usd');
  if (target !== null && (repay !== null || add !== null) && owed !== null && owed > 0) {
    const weightedNow = hf * owed;
    const repayExpected = Math.max(0, owed - weightedNow / target);
    const addExpected = Math.max(0, target * owed - weightedNow);
    const ok = (repay === null || close(repayExpected, repay, 0.5, 0.005)) && (add === null || close(addExpected, add, 0.5, 0.005));
    checks.push(
      check(
        'health.restore',
        'The repair amounts reach the target',
        `The debt to repay, and the weighted collateral to add, that take the health factor to the stated ${fmt(target)}, within $0.50 or 0.5%.`,
        ok ? 'passed' : 'failed',
        ok && repayExpected === 0 && addExpected === 0
          ? `At ${fmt(hf)} it is already above ${fmt(target)}, so there is nothing to repay or add, as stated.`
          : ok
          ? `Repaying $${usd(repayExpected)} or adding $${usd(addExpected)} of weighted collateral reaches ${fmt(target)}, as stated.`
          : `Reaching ${fmt(target)} takes repaying $${usd(repayExpected)} or adding $${usd(addExpected)}; the report states ${repay === null ? '—' : `$${usd(repay)}`} and ${add === null ? '—' : `$${usd(add)}`}.`,
      ),
    );
  }

  return checks;
}

export const HEALTH_NOT_COVERED = [
  'Each figure against Venus at the block the report names. That is the chain check, which reads the oracle prices, decimals and thresholds itself and is shown separately where it has run.',
  'What happens next: prices move, and a health factor is true only at its block.',
];
