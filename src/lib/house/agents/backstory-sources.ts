import { getAddress, isAddress, type Address } from 'viem';

import { nodeRealUrl } from '@/lib/chain/rpc';

import { isQuiet, type Pool } from './backstory-report';

/**
 * The public sources Backstory asks, at fixed addresses: nothing a buyer,
 * a token or a source supplies is ever opened as a URL.
 *
 * Each reader throws when its source did not answer, and returns an empty
 * or negative answer only when the source gave one, so "could not ask"
 * never reads as "there is none".
 */

const TIMEOUT_MS = 8_000;
const MAX_BYTES = 3_000_000;
/** DEX Screener returns at most this many pairs, without saying more exist. */
export const PAIR_LIMIT = 30;

export type Fetcher = typeof fetch;

/** Coins whose dollar value is not set by the token's own pool. Stablecoins, BNB, ETH and BTC as they trade on BNB Chain. */
const MAJOR = new Set([
  '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', // WBNB
  '0x55d398326f99059fF775485246999027B3197955', // USDT
  '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', // USDC
  '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d', // USD1
  '0xcE24439F2D9C6a2289F741120FE202248B666666', // U
  '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', // ETH
  '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', // BTCB
].map((address) => address.toLowerCase()));

const isMajor = (address: string) => MAJOR.has(address.toLowerCase()) || /^0x0{40}$/.test(address);

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : []);
const amount = (value: unknown): number => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const address = (value: unknown): Address | null => (typeof value === 'string' && isAddress(value, { strict: false }) ? getAddress(value) : null);

/** Text someone else wrote, made safe to print: one line, printable, short. */
export function clean(value: unknown, max = 40): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
  return text ? (text.length > max ? `${text.slice(0, max - 1)}…` : text) : null;
}

/** A JSON body within the size limit, or null for a plain "not found". One retry when the source is busy. */
async function readJson(url: string, fetcher: Fetcher, post?: Json): Promise<unknown> {
  const init: RequestInit = post ? { method: 'POST', body: JSON.stringify(post), headers: { 'content-type': 'application/json' } } : { headers: { accept: 'application/json' } };
  for (let attempt = 0; ; attempt++) {
    const response = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 404) return null;
    if (response.ok) {
      const body = await response.text();
      if (body.length > MAX_BYTES) throw new Error('The source’s answer was too large.');
      return JSON.parse(body);
    }
    if (attempt > 0 || (response.status !== 429 && response.status < 500)) throw new Error(`The source answered ${response.status}.`);
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

export interface SourceRecord { published: boolean; deployer: Address | null; block: bigint | null }

/** Sourcify: whether the source is published, who created the contract and in which block. */
export async function readSource(token: Address, fetcher: Fetcher = fetch): Promise<SourceRecord> {
  const body = await readJson(`https://sourcify.dev/server/v2/contract/56/${token}?fields=deployment`, fetcher);
  if (body === null) return { published: false, deployer: null, block: null };
  const { match, deployment } = obj(body);
  const made = obj(deployment);
  const block = typeof made.blockNumber === 'string' && /^\d+$/.test(made.blockNumber) ? BigInt(made.blockNumber) : null;
  return { published: match === 'match' || match === 'exact_match', deployer: address(made.deployer), block };
}

export interface HolderRecord { source: 'GoPlus' | 'NodeReal'; addresses: Address[]; count: number | null; creator: Address | null }

/**
 * Which addresses hold the most. Their balances are then read on chain, so
 * a list only ever nominates addresses. GoPlus allows a few reads a minute
 * for everyone behind one address; NodeReal's index answers when it will
 * not, where its key is set.
 */
export async function readHolderList(token: Address, fetcher: Fetcher = fetch): Promise<HolderRecord> {
  return fromGoPlus(token, fetcher).catch((refused: Error) => {
    const url = nodeRealUrl(56);
    if (!url) throw refused;
    return fromNodeReal(url, token, fetcher);
  });
}

const HOLDERS_READ = 10;

async function fromGoPlus(token: Address, fetcher: Fetcher): Promise<HolderRecord> {
  const body = obj(await readJson(`https://api.gopluslabs.io/api/v1/token_security/56?contract_addresses=${token}`, fetcher));
  // Over its limit it still answers 200, with its own code in the body.
  if (Number(body.code) !== 1) throw new Error('The holder source did not answer.');
  const record = obj(obj(body.result)[token.toLowerCase()]);
  return {
    source: 'GoPlus',
    addresses: distinct(list(record.holders).map((h) => h.address)),
    // It answers 0 for a token it has not counted yet.
    count: amount(record.holder_count) || null,
    creator: address(record.creator_address),
  };
}

/** `nr_getTokenHolders` with its fourth argument, which is what orders the answer by balance. */
async function fromNodeReal(url: string, token: Address, fetcher: Fetcher): Promise<HolderRecord> {
  const ask = async (method: string, params: unknown[]): Promise<unknown> => {
    const body = obj(await readJson(url, fetcher, { jsonrpc: '2.0', id: 1, method, params }));
    if (body.error || body.result === undefined) throw new Error('The holder index did not answer.');
    return body.result;
  };
  const top = `0x${HOLDERS_READ.toString(16)}`;
  const [holders, count] = await Promise.all([ask('nr_getTokenHolders', [token, top, '', top]), ask('nr_getTokenHolderCount', [token]).catch(() => null)]);
  const { details } = obj(holders);
  if (!Array.isArray(details)) throw new Error('The holder index answered in a shape this does not read.');
  return { source: 'NodeReal', addresses: distinct(list(details).map((h) => h.accountAddress)), count: amount(count) || null, creator: null };
}

const distinct = (values: unknown[]): Address[] => [...new Set(values.flatMap((value) => address(value) ?? []))].slice(0, HOLDERS_READ);

/** A pair's links are its base token's, so a pair this token only prices says nothing about it. */
const links = (pair: Json, token: Address): string[] => {
  if (address(obj(pair.baseToken).address) !== token) return [];
  const info = obj(pair.info);
  return [...list(info.websites), ...list(info.socials)].flatMap((item) => {
    try {
      const url = new URL(String(item.url));
      return url.protocol === 'https:' && !url.username && url.href.length <= 120 ? [url.href] : [];
    } catch {
      return [];
    }
  });
};

const openedAt = (value: unknown): string | null => {
  const at = Number(value);
  return Number.isFinite(at) && at > 1_577_836_800_000 && at <= Date.now() + 86_400_000 ? new Date(at).toISOString() : null;
};

/** DEX Screener: every pool it returns for the token, deepest first, and the links the project gave it. */
export async function readPools(token: Address, fetcher: Fetcher = fetch): Promise<{ pools: Pool[]; capped: boolean; links: string[] }> {
  const body = await readJson(`https://api.dexscreener.com/token-pairs/v1/bsc/${token}`, fetcher);
  if (body !== null && !Array.isArray(body)) throw new Error('The pool source’s answer was not a list.');
  const pairs = list(body);
  const pools = pairs.map((pair): Pool => {
    const base = obj(pair.baseToken);
    const quote = obj(pair.quoteToken);
    const other = String(base.address).toLowerCase() === token.toLowerCase() ? quote : base;
    return {
      dex: clean(pair.dexId, 24) ?? 'unknown',
      version: clean(Array.isArray(pair.labels) ? pair.labels[0] : null, 8),
      address: address(pair.pairAddress),
      pairedWith: clean(other.symbol, 16) ?? 'unknown',
      majorPair: isMajor(String(other.address)) || isMajor(token),
      liquidityUsd: amount(obj(pair.liquidity).usd),
      volume24hUsd: amount(obj(pair.volume).h24),
      openedAt: openedAt(pair.pairCreatedAt),
    };
  }).sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  return { pools, capped: pairs.length >= PAIR_LIMIT, links: [...new Set(pairs.flatMap((pair) => links(pair, token)))].slice(0, 5) };
}

/** DEX Screener's search: other BNB Chain tokens using the same symbol, with what their active pools against major coins hold. */
export async function readNamesakes(token: Address, symbol: string, fetcher: Fetcher = fetch): Promise<Array<{ address: string; liquidityUsd: number }>> {
  const body = obj(await readJson(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(symbol)}`, fetcher));
  if (!Array.isArray(body.pairs)) throw new Error('The search did not answer.');
  const found = new Map<string, number>();
  for (const pair of list(body.pairs)) {
    if (pair.chainId !== 'bsc') continue;
    const held = { liquidityUsd: amount(obj(pair.liquidity).usd), volume24hUsd: amount(obj(pair.volume).h24) };
    for (const [side, other] of [[obj(pair.baseToken), obj(pair.quoteToken)], [obj(pair.quoteToken), obj(pair.baseToken)]]) {
      const at = address(side.address);
      if (!at || at === token || String(side.symbol).toLowerCase() !== symbol.toLowerCase()) continue;
      found.set(at, (found.get(at) ?? 0) + (isMajor(String(other.address)) && !isQuiet(held) ? held.liquidityUsd : 0));
    }
  }
  return [...found].map(([at, liquidityUsd]) => ({ address: at, liquidityUsd }));
}

const LIST_FOR_MS = 6 * 60 * 60_000;
let pancake: { at: number; tokens: Set<string> } | null = null;

/** PancakeSwap's published token list, kept for a few hours: it is one file for every token. */
export async function onPancakeList(token: Address, fetcher: Fetcher = fetch, now = Date.now()): Promise<boolean> {
  if (!pancake || now - pancake.at > LIST_FOR_MS || fetcher !== fetch) {
    const tokens = list(obj(await readJson('https://tokens.pancakeswap.finance/pancakeswap-extended.json', fetcher)).tokens);
    if (!tokens.length) throw new Error('The token list was empty.');
    const read = { at: now, tokens: new Set(tokens.filter((t) => t.chainId === 56).map((t) => String(t.address).toLowerCase())) };
    if (fetcher !== fetch) return read.tokens.has(token.toLowerCase());
    pancake = read;
  }
  return pancake.tokens.has(token.toLowerCase());
}

/** Trust Wallet's open asset list: one file per token, "not found" when it has none. */
export async function onTrustWalletList(token: Address, fetcher: Fetcher = fetch): Promise<boolean> {
  const body = obj(await readJson(`https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/assets/${getAddress(token)}/info.json`, fetcher));
  // It keeps the files of tokens it has dropped, marked as such.
  return body.status === 'active';
}
