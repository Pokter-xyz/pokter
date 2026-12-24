import assert from 'node:assert/strict';
import test from 'node:test';

import { amountsAt, positionReport, priceAtTick, readCentrelineBrief, recentredRange, reportScope, type PositionInput } from '../src/lib/house/agents/centreline-math';
import { FARM, hasOpenPosition, lookThrough, MAX_LOOKED } from '../src/lib/house/agents/centreline';

type Report = { status: string; note: string; holds: Record<string, number>; range: { lower: number; upper: number }; price_now: number; move_to_reenter_pct?: number; placement_pct?: number; recentre: { ticks: { tickLower: number; tickUpper: number }; swap: string } };
const report = (p: PositionInput) => positionReport(p) as unknown as Report;

// USDT (token0) / WBNB (token1), 18 decimals each, as on BNB Chain.
const base: PositionInput = { id: '1', staked: false, symbol0: 'USDT', symbol1: 'WBNB', decimals0: 18, decimals1: 18, fee: 500, tickLower: -64180, tickUpper: -63980, liquidity: 4e17, tick: -65926, sqrtPrice: Math.sqrt(1.0001 ** -65926), feesRaw0: 0, feesRaw1: 0 };

test('amounts follow the v3 formulas on each side of the range', () => {
  const below = amountsAt(1e18, Math.sqrt(1.0001 ** -70000), -66000, -65000);
  assert.equal(below.raw1, 0);
  assert.ok(below.raw0 > 0);
  const above = amountsAt(1e18, Math.sqrt(1.0001 ** -60000), -66000, -65000);
  assert.equal(above.raw0, 0);
  assert.ok(above.raw1 > 0);
});

test('prices read the volatile token in the stablecoin, and out of range says which way and how far', () => {
  const r = report(base);
  assert.equal(r.status, 'out-of-range');
  // 1 / 1.0001^-65926 ≈ 729 USDT per WBNB.
  assert.ok(Math.abs(r.price_now - 1 / priceAtTick(-65926, 18, 18)) < 1e-3);
  assert.ok(r.range.lower < r.range.upper);
  assert.ok(Math.abs((r.move_to_reenter_pct as number) - Math.round((1 - r.range.upper / r.price_now) * 1000) / 10) < 0.11);
  assert.match(r.note, /above the range.*all USDT/);
  assert.equal(r.holds.WBNB, 0);
});

test('in range reports where price sits; re-centring keeps the width on the pool spacing', () => {
  const inside = report({ ...base, tickLower: -66080, tickUpper: -65880 });
  assert.equal(inside.status, 'in-range');
  assert.ok((inside.placement_pct as number) > 0 && (inside.placement_pct as number) < 100);
  const next = recentredRange(-65926, -64180, -63980, 500);
  assert.equal(next.tickUpper - next.tickLower, 200);
  assert.equal(Math.abs(next.tickLower % 10), 0);
  assert.ok(next.tickLower <= -65926 && -65926 < next.tickUpper);
});

test('closed positions and briefs', () => {
  assert.equal(positionReport({ ...base, liquidity: 0 }).status, 'closed');
  assert.equal(readCentrelineBrief('Check 0x54c06cC2623aAA2Dcc38B17fA07aD2e99b363C90').account, '0x54c06cC2623aAA2Dcc38B17fA07aD2e99b363C90');
  assert.equal(readCentrelineBrief('Check my LP').account, null);
});

/*
 * A wallet's positions as the chain would answer for them: the liquidity
 * left in each one it holds, then in each it has staked, numbered in that
 * order. `unread` is the call whose node does not answer.
 */
function chain({ wallet = [], farm = [], unread }: { wallet?: bigint[]; farm?: bigint[]; unread?: string }) {
  const all = [...wallet, ...farm];
  let reads = 0;
  const readContract = async ({ address, functionName, args }: { address: string; functionName: string; args: readonly unknown[] }) => {
    reads += 1;
    if (functionName === unread) throw new Error('node did not answer');
    const staked = address === FARM;
    if (functionName === 'balanceOf') return BigInt((staked ? farm : wallet).length);
    if (functionName === 'tokenOfOwnerByIndex') return (staked ? BigInt(wallet.length) : 0n) + (args[1] as bigint);
    assert.equal(functionName, 'positions');
    return [0n, FARM, FARM, FARM, 500, 0, 10, all[Number(args[0])], 0n, 0n, 0n, 0n];
  };
  const multicall = ({ contracts }: { contracts: Parameters<typeof readContract>[0][] }) => Promise.all(contracts.map(readContract));
  return { client: { readContract, multicall } as unknown as Parameters<typeof hasOpenPosition>[0], reads: () => reads };
}
const OWNER = '0x54c06cC2623aAA2Dcc38B17fA07aD2e99b363C90';
const open = (positions: Parameters<typeof chain>[0]) => hasOpenPosition(chain(positions).client, OWNER);
const closed = (n: number) => Array.from({ length: n }, () => 0n);

test('a withdrawn position still held is not an open one', async () => {
  assert.equal(await open({ wallet: [0n] }), false);
  assert.equal(await open({ wallet: [0n], farm: [0n] }), false);
  assert.equal(await open({}), false);
});

test('one open position is enough, in the wallet or staked in the farm', async () => {
  assert.equal(await open({ wallet: [0n, 5n] }), true);
  assert.equal(await open({ wallet: [0n], farm: [5n] }), true);
  assert.equal(await open({ wallet: [...closed(122), 5n, ...closed(40)] }), true, 'behind more closed ones than a report lists');
});

test('open positions come first, the newest of them first, wherever they are held', async () => {
  const { held, looked } = await lookThrough(chain({ wallet: [5n, ...closed(30), 5n], farm: [0n, 5n] }).client, OWNER);
  assert.equal(held, 34);
  assert.equal(looked.length, 34);
  assert.deepEqual(looked.slice(0, 5).map(({ id, staked, open }) => [Number(id), staked, open]), [[33, true, true], [31, false, true], [0, false, true], [32, true, false], [30, false, false]]);
});

test('a wallet of thousands is looked through from its last position, up to a limit', async () => {
  const { client, reads } = chain({ wallet: [5n, ...closed(58_000), 5n] });
  const { held, looked } = await lookThrough(client, OWNER);
  assert.equal(held, 58_002);
  assert.equal(looked.length, MAX_LOOKED);
  assert.deepEqual(looked.filter((p) => p.open).map((p) => Number(p.id)), [58_001]);
  assert.equal(reads(), 2 + 2 * MAX_LOOKED);
});

test('a wallet that could not be read is an error, never an empty wallet', async () => {
  for (const unread of ['balanceOf', 'tokenOfOwnerByIndex', 'positions']) {
    await assert.rejects(open({ wallet: [5n], unread }), /node did not answer/, unread);
  }
});

test('the summary counts what is open and the note says what was left out', () => {
  const scope = (over: Partial<Parameters<typeof reportScope>[0]>) => reportScope({ held: 2, looked: 2, open: 2, listed: 2, inRange: 1, outOfRange: 1, ...over });
  assert.deepEqual(scope({}), { summary: '2 open positions: 1 in range, 1 out of range and earning nothing.', note: null });
  assert.deepEqual(scope({ held: 3, looked: 3, listed: 3 }), { summary: '2 open positions: 1 in range, 1 out of range and earning nothing; 1 closed.', note: null });
  assert.match(scope({ held: 0, looked: 0, open: 0, listed: 0, inRange: 0, outOfRange: 0 }).summary, /^No PancakeSwap v3 positions/);
  assert.equal(scope({ held: 1, looked: 1, open: 0, listed: 1, inRange: 0, outOfRange: 0 }).summary, '0 open positions: 0 in range, 0 out of range and earning nothing; 1 closed.');

  assert.equal(scope({ held: 30, looked: 30, listed: 20 }).note, 'This report covers 20 of 30 positions, open ones first. Those left out are closed.');
  assert.deepEqual(scope({ held: 246, looked: 246, open: 41, listed: 20, inRange: 12, outOfRange: 8 }), {
    summary: '41 open positions. The 20 newest of them: 12 in range, 8 out of range and earning nothing; 205 closed.',
    note: 'This report covers 20 of 246 positions, open ones first. 21 more open positions are not listed.',
  });
});

test('positions not looked at are never counted as closed, or as none', () => {
  const some = reportScope({ held: 1_109, looked: 500, open: 83, listed: 20, inRange: 15, outOfRange: 5 });
  assert.equal(some.summary, 'At least 83 open positions. The 20 newest of them: 15 in range, 5 out of range and earning nothing.');
  assert.equal(some.note, 'This report covers 20 of 1,109 positions, open ones first. 63 more open positions are not listed. 609 positions were not looked at and may be open.');
  const none = reportScope({ held: 58_233, looked: 500, open: 0, listed: 20, inRange: 0, outOfRange: 0 });
  assert.equal(none.summary, 'No open position among the 500 looked at, of 58,233 held.');
  assert.match(none.note ?? '', /57,733 positions were not looked at and may be open\.$/);
});
