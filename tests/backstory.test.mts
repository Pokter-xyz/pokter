import assert from 'node:assert/strict';
import test from 'node:test';

import { checkDeliveredPlan } from '../src/lib/delivery/plan-checks';
import { backstory } from '../src/lib/house/agents/backstory';
import { readBackstory, type BackstoryClient } from '../src/lib/house/agents/backstory-read';
import { ageInWords, backstoryAnswer, backstoryFindings, readBackstoryBrief, type BackstoryFacts, type Pool } from '../src/lib/house/agents/backstory-report';
import { clean, onTrustWalletList, readHolderList, readNamesakes, readPools, readSource } from '../src/lib/house/agents/backstory-sources';

const TOKEN = '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82';
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const MAKER = '0x0F9399FC81DaC77908A2Dde54Bb87Ee2D17a3373';
const WHALE = '0xF977814e90dA44bFA03b6295A0616a897441aceC';
const POOL = '0x133B3D95bAD5405d14d53473671200e9342896BF';
const OTHER = '0xB9d1b6F9794CEe6eA127efa62faa631Cd072279c';
const DEAD = '0x000000000000000000000000000000000000dEaD';
const NOW = new Date('2026-12-29T12:00:00Z');

const pool = (over: Partial<Pool> = {}): Pool => ({ dex: 'pancakeswap', version: 'v3', address: POOL, pairedWith: 'WBNB', majorPair: true, liquidityUsd: 3_000_000, volume24hUsd: 200_000, openedAt: '2023-04-01T00:00:00.000Z', ...over });
const established: BackstoryFacts = {
  token: TOKEN, name: 'PancakeSwap Token', symbol: 'Cake', now: NOW,
  source: { published: true }, createdAt: '2020-09-22T05:47:49.000Z',
  creator: { address: MAKER, isContract: false, share: 0 },
  holders: [{ address: WHALE, kind: 'wallet', share: 0.05 }, { address: POOL, kind: 'pool', share: 0.04 }],
  holderSource: 'GoPlus', holderCount: 1_900_000, burnedShare: 0.94,
  pools: [pool()], poolsCapped: false, lists: { pancakeswap: true, trustwallet: true }, links: [], namesakes: [],
};
const about = (facts: BackstoryFacts, topic: string) => backstoryFindings(facts).find((f) => f.topic === topic)!;

test('an established token has every finding in its favour, and is still not called good', () => {
  const findings = backstoryFindings(established);
  assert.deepEqual(findings.map((f) => f.level), Array(7).fill('ok'));
  const answer = backstoryAnswer(established, findings);
  assert.match(answer, /^PancakeSwap Token \(Cake\): 7 of 7 things checked speak for it, 0 against\./);
  assert.match(answer, /news, the team and any court cases were not checked, and it is not advice to buy/);
});

test('a source that did not answer is unknown, never a finding for or against', () => {
  const nothing: BackstoryFacts = { ...established, source: null, createdAt: null, creator: null, holders: null, holderCount: null, burnedShare: null, pools: null, lists: { pancakeswap: null, trustwallet: null }, namesakes: null };
  const findings = backstoryFindings(nothing);
  assert.deepEqual(findings.map((f) => f.level), Array(7).fill('unknown'));
  assert.match(backstoryAnswer(nothing, findings), /Not answered: age, source code, who made it/);
  assert.equal(about({ ...established, lists: { pancakeswap: false, trustwallet: null } }, 'Public lists').level, 'unknown');
  assert.equal(about({ ...established, lists: { pancakeswap: false, trustwallet: false } }, 'Public lists').level, 'note');
});

test('a new token is marked new, and its creator holding none is not counted for it', () => {
  const fresh: BackstoryFacts = { ...established, createdAt: null, pools: [pool({ openedAt: '2026-12-29T02:00:00.000Z' })] };
  assert.equal(about(fresh, 'Age').level, 'caution');
  assert.match(about(fresh, 'Age').finding, /^Its oldest pool found opened on 29 December 2026, less than a day ago/);
  assert.equal(about(fresh, 'Who made it').level, 'note');
  assert.equal(ageInWords('2026-12-20T00:00:00Z', NOW), '9 days');
  assert.equal(ageInWords('2026-06-29T00:00:00Z', NOW), '6 months');
  assert.equal(ageInWords('2025-12-01T00:00:00Z', NOW), '1 year');
});

test('concentration counts wallets, and an unnamed contract with a large share is never in the token’s favour', () => {
  const held = (share: number, kind: 'wallet' | 'contract' | 'pool') => about({ ...established, holders: [{ address: WHALE, kind, share }] }, 'Who holds it');
  assert.equal(held(0.22, 'wallet').level, 'caution');
  assert.equal(held(0.15, 'wallet').level, 'note');
  assert.equal(held(0.5, 'contract').level, 'note');
  assert.match(held(0.5, 'contract').finding, /A contract \(0xF977.*\) holds 50%/);
  assert.equal(held(0.6, 'pool').level, 'ok');
  assert.equal(about({ ...established, creator: { address: MAKER, isContract: false, share: 0.08 } }, 'Who made it').level, 'caution');
  assert.match(about({ ...established, creator: { address: MAKER, isContract: true, share: 0 } }, 'Who made it').finding, /through another contract/);
});

test('liquidity against an unknown token is not counted as a market', () => {
  const fake = { ...established, pools: [pool({ majorPair: false, liquidityUsd: 9_000_000 })] };
  assert.equal(about(fake, 'Where it trades').level, 'caution');
  assert.match(about(fake, 'Where it trades').finding, /only with little-known tokens/);
  assert.equal(about({ ...established, pools: [] }, 'Where it trades').level, 'caution');
  assert.match(about({ ...established, pools: [pool({ liquidityUsd: 9_000 })] }, 'Where it trades').finding, /^\$9,000 of liquidity across 1 active pool .*thin/);
  assert.match(about({ ...established, poolsCapped: true }, 'Where it trades').finding, /^At least \$3,000,000/);
});

test('a token is called a possible copy only beside a namesake with a real market', () => {
  const small = { ...established, pools: [pool({ liquidityUsd: 12_000 })] };
  const beside = (facts: BackstoryFacts, liquidityUsd: number) => about({ ...facts, namesakes: [{ address: OTHER, liquidityUsd }] }, 'The right token');
  assert.equal(beside(small, 13_000_000).level, 'caution');
  const copy = { ...small, namesakes: [{ address: OTHER, liquidityUsd: 13_000_000 }] };
  assert.match(backstoryAnswer(copy, backstoryFindings(copy)), /^Careful: this may be a copy of a better-known token called Cake\./);
  assert.match(beside(small, 13_000_000).finding, new RegExp(`The one at ${OTHER} has far more liquidity .* may be a copy`));
  // An old token whose pools emptied is not a copy of a tiny newcomer.
  assert.equal(beside({ ...established, pools: [] }, 6_342).level, 'note');
  assert.equal(beside(established, 12_000).level, 'ok');
});

test('a brief names one token, and is not a price prediction', () => {
  assert.equal(readBackstoryBrief(`Who holds ${TOKEN}?`).token, TOKEN.toLowerCase());
  assert.equal(readBackstoryBrief(`${TOKEN} and again ${TOKEN.toLowerCase()}`).problem, null);
  assert.match(backstory.check('Is CAKE a real project?')!.error, /no token address/);
  assert.match(backstory.check(`Compare ${TOKEN} with ${OTHER}`)!.error, /more than one address/);
  assert.match(backstory.check(`Price prediction for ${TOKEN}`)!.error, /does not predict/);
  // A transaction hash is not a token address.
  assert.match(backstory.check(`Look at 0x${'a'.repeat(64)}`)!.error, /no token address/);
});

/** Answers by address, so a reader that asks anywhere else fails its test. */
const web = (answers: Record<string, unknown>, asked: string[] = []): typeof fetch => (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  asked.push(url);
  assert.equal(init?.redirect, 'error');
  const key = Object.keys(answers).find((part) => url.includes(part));
  assert.ok(key, `unexpected address ${url}`);
  const answer = answers[key];
  return typeof answer === 'number' ? new Response('no', { status: answer }) : new Response(JSON.stringify(answer));
}) as typeof fetch;

const PAIR = { chainId: 'bsc', dexId: 'pancakeswap', labels: ['v3'], pairAddress: POOL, baseToken: { address: TOKEN, symbol: 'Cake' }, quoteToken: { address: WBNB, symbol: 'WBNB' }, liquidity: { usd: 3_000_000 }, volume: { h24: 200_000 }, pairCreatedAt: Date.parse('2023-04-01T00:00:00Z'), info: { websites: [{ url: 'https://pancakeswap.finance/' }, { url: 'javascript:alert(1)' }], socials: [{ url: 'http://x.com/insecure' }] } };
const SOURCES = {
  'sourcify.dev': { match: 'match', deployment: { blockNumber: '693963', deployer: MAKER } },
  'gopluslabs.io': { code: 1, result: { [TOKEN.toLowerCase()]: { holder_count: '1904675', creator_address: MAKER.toLowerCase(), holders: [{ address: DEAD, percent: '0.1' }, { address: WHALE, percent: '0.99' }, { address: POOL, percent: '0.2' }] } } },
  'token-pairs/v1/bsc': [PAIR],
  'dex/search': { pairs: [PAIR, { ...PAIR, baseToken: { address: OTHER, symbol: 'CAKE' }, liquidity: { usd: 12_000 } }, { ...PAIR, chainId: 'base', baseToken: { address: OTHER, symbol: 'CAKE' } }] },
  'pancakeswap-extended.json': { tokens: [{ chainId: 56, address: TOKEN }] },
  'trustwallet/assets': { status: 'active' },
};

test('each source’s "none" is told apart from its "could not say"', async () => {
  assert.deepEqual(await readSource(TOKEN, web({ 'sourcify.dev': 404 })), { published: false, deployer: null, block: null });
  await assert.rejects(readSource(TOKEN, web({ 'sourcify.dev': 403 })));
  assert.equal(await onTrustWalletList(TOKEN, web({ 'trustwallet/assets': 404 })), false);
  assert.equal(await onTrustWalletList(TOKEN, web({ 'trustwallet/assets': { status: 'abandoned' } })), false);
  await assert.rejects(readPools(TOKEN, web({ 'token-pairs': { error: 'busy' } })));
  assert.deepEqual((await readPools(TOKEN, web({ 'token-pairs': [] }))).pools, []);
  // A new token it has not counted answers 0 holders, which is not a count.
  assert.equal((await readHolderList(TOKEN, web({ 'gopluslabs.io': { code: 1, result: { [TOKEN.toLowerCase()]: { holder_count: '0' } } } }))).count, null);
});

test('links are taken only from pairs the token leads, and only as https', async () => {
  assert.deepEqual((await readPools(TOKEN, web({ 'token-pairs': [PAIR] }))).links, ['https://pancakeswap.finance/']);
  const priced = { ...PAIR, baseToken: { address: OTHER, symbol: 'X' }, quoteToken: { address: TOKEN, symbol: 'Cake' } };
  const read = await readPools(TOKEN, web({ 'token-pairs': [priced] }));
  assert.deepEqual(read.links, []);
  assert.equal(read.pools[0].pairedWith, 'X');
  assert.equal(read.pools[0].majorPair, false);
});

test('same-name tokens are counted on BNB Chain only, whatever the case of the symbol', async () => {
  assert.deepEqual(await readNamesakes(TOKEN, 'Cake', web(SOURCES)), [{ address: OTHER, liquidityUsd: 12_000 }]);
});

test('the second holder source is asked only when the first refuses and its key is set', async () => {
  const limited = { 'gopluslabs.io': { code: 4029, message: 'too many requests' }, 'nodereal.io': { jsonrpc: '2.0', id: 1, result: { pageKey: '', details: [{ accountAddress: WHALE.toLowerCase(), tokenBalance: '0x10' }] } } };
  const had = process.env.NODEREAL_API_KEY;
  try {
    delete process.env.NODEREAL_API_KEY;
    await assert.rejects(readHolderList(TOKEN, web(limited)));
    process.env.NODEREAL_API_KEY = 'test-key';
    const read = await readHolderList(TOKEN, web(limited));
    assert.deepEqual([read.source, read.addresses, read.creator], ['NodeReal', [WHALE], null]);
    const asked: string[] = [];
    assert.equal((await readHolderList(TOKEN, web(SOURCES, asked))).source, 'GoPlus');
    assert.equal(asked.length, 1);
  } finally {
    if (had === undefined) delete process.env.NODEREAL_API_KEY; else process.env.NODEREAL_API_KEY = had;
  }
});

test('text from a token or a directory is printed as one short line', () => {
  assert.equal(clean('Good\n\u202Etoken\u0000  name'), 'Good token name');
  assert.equal(clean('x'.repeat(200))!.length, 40);
  assert.equal(clean('  \n '), null);
});

/** 1,000 tokens made, 200 burned, so shares are of 800. */
const BALANCES: Record<string, bigint> = { [DEAD.toLowerCase()]: 200n, [WHALE.toLowerCase()]: 80n, [POOL.toLowerCase()]: 400n };
const chain = (code: Record<string, string> = {}): BackstoryClient => ({
  getBlockNumber: async () => 100n,
  getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: blockNumber === 693_963n ? 1_600_753_669n : 1_798_545_600n }),
  getCode: async ({ address }: { address: string }) => code[address.toLowerCase()] ?? (address === TOKEN || address === POOL ? '0x6080' : undefined),
  readContract: async ({ functionName, args, blockNumber }: { functionName: string; args?: string[]; blockNumber?: bigint }) => {
    if (functionName === 'balanceOf') {
      assert.equal(blockNumber, 97n, 'every balance at the one block');
      return BALANCES[args![0].toLowerCase()] ?? 0n;
    }
    return { name: 'PancakeSwap Token', symbol: 'Cake', decimals: 18, totalSupply: 1_000n }[functionName];
  },
}) as unknown as BackstoryClient;

test('holders are the source’s names with the chain’s balances, as shares of what is not burned', async () => {
  const read = await readBackstory(TOKEN, chain(), { fetcher: web(SOURCES), now: NOW });
  assert.ok(read.ok);
  assert.deepEqual(read.facts.holders, [
    { address: POOL, kind: 'pool', share: 0.5 },
    { address: DEAD, kind: 'burned', share: 0.2 },
    // The source said 99%.
    { address: WHALE, kind: 'wallet', share: 0.1 },
  ]);
  assert.equal(read.facts.burnedShare, 0.2);
  assert.equal(read.facts.createdAt, '2020-09-22T05:47:49.000Z');
  assert.deepEqual(read.facts.creator, { address: MAKER, isContract: false, share: 0 });
  assert.deepEqual(read.asOf, { block: '97', time: '2026-12-29T12:00:00.000Z' });
});

test('money in pools that hardly trade is told apart, and never the reason a market looks deep', () => {
  const parked = pool({ liquidityUsd: 1_000_000, volume24hUsd: 300 });
  const mixed = about({ ...established, pools: [pool(), parked] }, 'Where it trades');
  assert.equal(mixed.level, 'ok');
  assert.match(mixed.finding, /^\$3,000,000 of liquidity across 1 active pool .*\$200,300 traded.* Another \$1,000,000 sits in 1 pool that hardly trades/);
  const shallow = about({ ...established, pools: [pool({ liquidityUsd: 9_000, volume24hUsd: 500 }), parked] }, 'Where it trades');
  assert.equal(shallow.level, 'caution');
  assert.match(shallow.finding, /^\$9,000 .*thin.*Another \$1,000,000/);
  const only = about({ ...established, pools: [parked] }, 'Where it trades');
  assert.equal(only.level, 'caution');
  assert.match(only.finding, /^Its 1 pool .* holds \$1,000,000 but hardly trades: \$300 in the last day/);
  // A slow pool that works, at a fifth of a percent a day, and a speck of quiet money are not worth a warning.
  const slow = about({ ...established, pools: [pool({ volume24hUsd: 6_000 }), pool({ liquidityUsd: 10_000, volume24hUsd: 0 })] }, 'Where it trades');
  assert.doesNotMatch(slow.finding, /hardly/);
});

test('a copy cannot make itself the real token with a pool nobody trades in', async () => {
  const claim = { ...PAIR, baseToken: { address: OTHER, symbol: 'CAKE' }, liquidity: { usd: 90_000_000 }, volume: { h24: 12 } };
  const namesakes = await readNamesakes(TOKEN, 'Cake', web({ ...SOURCES, 'dex/search': { pairs: [claim] } }));
  assert.deepEqual(namesakes, [{ address: OTHER, liquidityUsd: 0 }]);
  assert.equal(about({ ...established, namesakes }, 'The right token').level, 'ok');
  // Nor is a real token called a copy because its own pools had a quiet day.
  const quietDay = { ...established, pools: [pool({ volume24hUsd: 0 })], namesakes: [{ address: OTHER, liquidityUsd: 200_000 }] };
  assert.equal(about(quietDay, 'The right token').level, 'note');
});

test('a wallet is refused; holders or pools that could not be read throw, so the job is asked again', async () => {
  const wallet = await readBackstory(WHALE, chain(), { fetcher: web(SOURCES), now: NOW });
  assert.equal(wallet.ok, false);
  for (const down of ['gopluslabs.io', 'token-pairs/v1/bsc']) {
    await assert.rejects(readBackstory(TOKEN, chain(), { fetcher: web({ ...SOURCES, [down]: 403 }), now: NOW }), /did not answer/, down);
  }
  // Any other source failing leaves its own part unknown.
  const partial = await readBackstory(TOKEN, chain(), { fetcher: web({ ...SOURCES, 'sourcify.dev': 403, 'trustwallet/assets': 403 }), now: NOW });
  assert.ok(partial.ok);
  assert.equal(partial.facts.source, null);
  assert.equal(partial.facts.lists.trustwallet, null);
});

test('its report passes the checks Pokter runs on research reports', async () => {
  const findings = backstoryFindings(established);
  const content = { token: TOKEN, answer: backstoryAnswer(established, findings), findings, as_of: { block: '97', time: NOW.toISOString() }, sources: ['Sourcify'] };
  const report = checkDeliveredPlan(JSON.stringify({ version: 1, response: { content: JSON.stringify(content), content_type: 'application/json' } }), `Research ${TOKEN}`);
  assert.equal(report?.kind, 'research');
  assert.deepEqual(report.checks.filter((c) => c.outcome === 'failed'), []);
});

test('an example left blank asks the buyer for a token, since a wallet is refused', async () => {
  const { placeholderIssue } = await import('../src/lib/hire/example-wallet');
  const blank = backstory.skill.examples.filter((example) => example.includes('0x…'));
  assert.ok(blank.length > 0);
  for (const example of blank) assert.match(placeholderIssue(example) ?? '', /with the token to check/, example);
});
