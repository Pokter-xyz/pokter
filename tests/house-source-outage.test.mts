import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';

import { decodeFunctionData, encodeFunctionResult, getAddress, multicall3Abi, parseAbi, toFunctionSelector, type Address, type Hex } from 'viem';

import { brinkwatch } from '../src/lib/house/agents/brinkwatch';
import { centreline, FARM, POSITION_MANAGER } from '../src/lib/house/agents/centreline';
import { cresthold } from '../src/lib/house/agents/cresthold';
import { gridloom } from '../src/lib/house/agents/gridloom';
import { touchstone } from '../src/lib/house/agents/touchstone';
import { HOUSE_AGENTS } from '../src/lib/house/registry';

/*
 * A house agent's "no" ends the job for good, so it may only be said of a
 * brief that can never be answered. A node that did not answer must throw,
 * which has the job asked again, and must never be reported as a fact about
 * the chain. Each agent runs here against a stand-in node where one read at
 * a time can be made to fail.
 */

const abi = parseAbi([
  'function name() view returns (string)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)', 'function owner() view returns (address)', 'function getOwner() view returns (address)',
  'function getPair(address,address) view returns (address)', 'function getPool(address,address,uint24) view returns (address)', 'function token0() view returns (address)', 'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160, int24, uint16, uint16, uint16, uint32, bool)',
  'function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)', 'function getRoundData(uint80) view returns (uint80, int256, uint256, uint256, uint80)',
  'function getAllMarkets() view returns (address[])', 'function oracle() view returns (address)', 'function supplyCaps(address) view returns (uint256)', 'function getUnderlyingPrice(address) view returns (uint256)',
  'function underlying() view returns (address)', 'function supplyRatePerBlock() view returns (uint256)', 'function interestRateModel() view returns (address)', 'function getCash() view returns (uint256)', 'function totalBorrows() view returns (uint256)', 'function totalReserves() view returns (uint256)', 'function reserveFactorMantissa() view returns (uint256)', 'function exchangeRateStored() view returns (uint256)',
  'function getSupplyRate(uint256,uint256,uint256,uint256) view returns (uint256)',
  'function quoteExactInputSingle((address,address,uint256,uint24,uint160)) returns (uint256, uint160, uint32, uint256)',
  'function getAssetsIn(address) view returns (address[])', 'function getAccountLiquidity(address) view returns (uint256, uint256, uint256)', 'function getAccountSnapshot(address) view returns (uint256, uint256, uint256, uint256)', 'function markets(address) view returns (bool, uint256, bool, uint256)',
  'function tokenOfOwnerByIndex(address,uint256) view returns (uint256)',
  'function positions(uint256) view returns (uint96, address, address, address, uint24, int24, int24, uint128, uint256, uint256, uint128, uint128)',
  'function collect((uint256,address,uint128,uint128)) returns (uint256, uint256)',
  'function probe(address,address) payable returns (uint256, uint256, uint256, uint256, uint8)',
]);

/** What the contract says, or the raw bytes it returns; REVERTS when the contract refuses the call, DOWN when the node does not answer it. */
const REVERTS = Symbol('reverts');
const DOWN = Symbol('down');
class Raw { constructor(readonly bytes: Hex) {} }
type Say = (call: { to: Address; name: string; args: readonly unknown[] }) => unknown;

const NAMES = new Map(abi.map((item) => [toFunctionSelector(item), item.name as string]));
const AGGREGATE = toFunctionSelector('function aggregate3((address,bool,bytes)[])');
/** Past the block Multicall3 was deployed at, which viem checks. */
const HEAD = 100_000_000n;
const NOW = new Date('2026-12-29T12:00:00Z');
const hex = (n: bigint | number): Hex => `0x${n.toString(16)}`;

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function node(say: Say): void {
  const one = (to: Hex, data: Hex): Hex | typeof REVERTS | typeof DOWN => {
    const functionName = NAMES.get(data.slice(0, 10) as Hex);
    if (!functionName) return REVERTS;
    const { args } = decodeFunctionData({ abi, data });
    const result = say({ to: getAddress(to), name: functionName, args: (args ?? []) as readonly unknown[] });
    if (result instanceof Raw) return result.bytes;
    return result === REVERTS || result === DOWN ? result : encodeFunctionResult({ abi, functionName, result } as never);
  };
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    const { id, method, params } = JSON.parse(init.body) as { id: number; method: string; params: Array<{ to: Hex; data: Hex }> };
    const reply = (fields: object) => new Response(JSON.stringify({ jsonrpc: '2.0', id, ...fields }), { headers: { 'content-type': 'application/json' } });
    const down = () => reply({ error: { code: -32000, message: 'header not found' } });
    if (method === 'eth_blockNumber') return reply({ result: hex(HEAD) });
    if (method === 'eth_getBlockByNumber') return reply({ result: { number: hex(HEAD), timestamp: hex(NOW.getTime() / 1000), transactions: [] } });
    if (method === 'eth_getCode') return reply({ result: '0x6080' });
    if (method === 'eth_getStorageAt') return reply({ result: `0x${'0'.repeat(64)}` });
    if (method === 'eth_gasPrice') return reply({ result: hex(100_000_000) });
    const { to, data } = params[0]!;
    if (!data.startsWith(AGGREGATE)) {
      const answer = one(to, data);
      return answer === DOWN ? down() : answer === REVERTS ? reply({ error: { code: 3, message: 'execution reverted', data: '0x' } }) : reply({ result: answer });
    }
    const [calls] = decodeFunctionData({ abi: multicall3Abi, data }).args as unknown as [Array<{ target: Hex; callData: Hex }>];
    const answers = calls.map(({ target, callData }) => one(target, callData));
    if (answers.includes(DOWN)) return down();
    return reply({ result: encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result: answers.map((a) => ({ success: a !== REVERTS, returnData: a === REVERTS ? '0x' : (a as Hex) })) }) });
  }) as typeof fetch;
}

/** `say`, with some reads failing at the node. */
const without = (say: Say, ...names: string[]): Say => (call) => (names.includes(call.name) ? DOWN : say(call));

const ZERO = getAddress(`0x${'0'.repeat(40)}`);
const at = (n: number): Address => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
const run = (agent: (typeof HOUSE_AGENTS)[number], brief = agent.skill.examples[0]!) => agent.run(brief, { chainId: 56, now: NOW });
type Content = Record<string, unknown>;
const content = async (work: ReturnType<typeof run>): Promise<Content> => {
  const result = await work;
  assert.ok(result.ok, result.ok ? '' : result.error);
  return result.content as Content;
};

test('no agent answers, or refuses, a brief it can do while its source is down', async () => {
  for (const agent of HOUSE_AGENTS) {
    globalThis.fetch = (async () => new Response('busy', { status: 400 })) as typeof fetch;
    await assert.rejects(run(agent), agent.slug);
  }
});

const token: Say = ({ name, args }) => ({
  name: 'Coin', symbol: 'COIN', decimals: 18, totalSupply: 1_000n, owner: at(7), getOwner: REVERTS, getPair: ZERO,
  latestRoundData: [1n, 700n * 10n ** 8n, 0n, 0n, 1n], probe: [0n, 0n, 0n, 0n, 1],
  balanceOf: args[0] === at(7) ? 300n : 0n,
})[name] ?? REVERTS;

test('Touchstone reports a simulation the token stopped, never one the node did not run', async () => {
  node(without(token, 'probe'));
  await assert.rejects(run(touchstone));
  node((call) => (call.name === 'probe' ? REVERTS : token(call)));
  const reasons = (await content(run(touchstone))).reasons as Array<{ finding: string }>;
  assert.match(reasons[0]!.finding, /could not be simulated: the token’s own code stopped it/);
});

test('Touchstone never reads a failed balance as a zero one', async () => {
  node(without(token, 'balanceOf'));
  await assert.rejects(run(touchstone));
  node(token);
  assert.equal(((await content(run(touchstone))).measured as { holdings_pct: { owner: number } }).holdings_pct.owner, 30);
});

test('Touchstone still answers for an older token whose symbol is not text', async () => {
  node((call) => (call.name === 'symbol' ? new Raw(`0x${'4d4b52'.padEnd(64, '0')}`) : token(call)));
  await content(run(touchstone));
});

const [VUSDT, VUSDC] = [at(11), at(12)];
const markets: Say = ({ to, name }) => ({
  getAllMarkets: [VUSDT, VUSDC], oracle: at(20), symbol: to === VUSDT ? 'vUSDT' : 'vUSDC', underlying: to === VUSDT ? at(31) : at(32),
  supplyRatePerBlock: 10n ** 9n, interestRateModel: at(40), getCash: 10n ** 24n, totalBorrows: 10n ** 24n, totalReserves: 0n, reserveFactorMantissa: 0n,
  totalSupply: 10n ** 24n, exchangeRateStored: 10n ** 18n, supplyCaps: 10n ** 26n, getUnderlyingPrice: 10n ** 18n, getSupplyRate: 10n ** 9n,
  quoteExactInputSingle: [999n * 10n ** 18n, 0n, 0, 100_000n],
})[name] ?? REVERTS;

test('Cresthold never says a market or a pool does not exist because it could not be read', async () => {
  for (const read of ['symbol', 'quoteExactInputSingle', 'getSupplyRate']) {
    node(without(markets, read));
    await assert.rejects(run(cresthold), read);
  }
  node((call) => (call.name === 'quoteExactInputSingle' ? REVERTS : markets(call)));
  assert.match(JSON.stringify(await content(run(cresthold))), /No PancakeSwap v3 pool from USDT to USDC/);
});

test('Brinkwatch reads every coin’s name before judging a loan, since a dollar coin is stressed differently', async () => {
  const loan: Say = ({ to, name }) => ({
    oracle: at(20), getAssetsIn: [VUSDT, VUSDC], getAccountLiquidity: [0n, 100n * 10n ** 18n, 0n], getUnderlyingPrice: 10n ** 18n,
    getAccountSnapshot: to === VUSDT ? [0n, 1_000n * 10n ** 18n, 0n, 10n ** 18n] : [0n, 0n, 500n * 10n ** 18n, 10n ** 18n],
    markets: [true, 6n * 10n ** 17n, false, 6n * 10n ** 17n], symbol: to === VUSDT ? 'vUSDT' : 'vUSDC',
  })[name] ?? REVERTS;
  node(without(loan, 'symbol'));
  await assert.rejects(run(brinkwatch));
  node(loan);
  assert.match(JSON.stringify(await content(run(brinkwatch))), /USDC/);
});

const feed: Say = ({ name, args }) => {
  const priced = (round: bigint) => [round, (700n + (round % 7n)) * 10n ** 8n, 0n, BigInt(NOW.getTime() / 1000) - (1_000n - round) * 3_600n, round];
  return ({
    getPool: at(50), slot0: [2n ** 96n * 27n, 0, 0, 0, 0, 0, true], liquidity: 10n ** 20n, token0: at(1), decimals: 8,
    latestRoundData: priced(1_000n), getRoundData: name === 'getRoundData' ? priced(args[0] as bigint) : null,
  } as Record<string, unknown>)[name] ?? REVERTS;
};

test('Gridloom measures a week from rounds it read, and skips only rounds the feed does not have', async () => {
  node(without(feed, 'getRoundData'));
  await assert.rejects(run(gridloom));
  // The round the feed's pace is taken from answers; the week itself does not.
  node((call) => (call.name === 'getRoundData' && call.args[0] !== 700n ? DOWN : feed(call)));
  await assert.rejects(run(gridloom));
  node((call) => (call.name === 'getRoundData' && (call.args[0] as bigint) % 10n === 1n ? REVERTS : feed(call)));
  const { volatility } = (await content(run(gridloom))) as { volatility: { samples: number } | null };
  assert.ok(volatility && volatility.samples > 100 && volatility.samples < 168, JSON.stringify(volatility));
});

test('Centreline never assumes a token’s decimals because they could not be read, now or on the next job', async () => {
  const position: Say = ({ to, name }) => ({
    balanceOf: to === POSITION_MANAGER ? 1n : 0n, tokenOfOwnerByIndex: 5n,
    positions: [0n, ZERO, at(61), at(62), 500, -100, 100, 10n ** 12n, 0n, 0n, 0n, 0n],
    getPool: at(60), slot0: [2n ** 96n, 0, 0, 0, 0, 0, true], collect: [2_000_000n, 0n],
    symbol: to === at(61) ? 'SIXA' : 'SIXB', decimals: 6,
  })[name] ?? REVERTS;
  assert.notEqual(POSITION_MANAGER, FARM);
  node(without(position, 'decimals'));
  await assert.rejects(run(centreline));
  node(position);
  const [report] = (await content(run(centreline))).positions as Array<{ uncollected_fees: Record<string, number> }>;
  assert.equal(report!.uncollected_fees.SIXA, 2);
});
