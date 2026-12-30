/**
 * Backstory's report, pure: facts in, findings out, each with the source it
 * rests on and how far that source was checked.
 *
 * It says what the public record shows for a token and against it, never
 * that a project is good or a scam: a token can pass every line here and
 * still be worthless. A source that did not answer is `unknown`, which is
 * kept apart from a source that answered and had nothing.
 */

export type Level = 'ok' | 'caution' | 'note' | 'unknown';
export type HolderKind = 'burned' | 'pool' | 'contract' | 'wallet';

export interface Holder {
  address: string;
  kind: HolderKind;
  /** Of the supply that is not burned; for a burn address, of the whole supply. */
  share: number;
}

export interface Pool {
  dex: string;
  version: string | null;
  /** Null for a pool that lives inside a shared vault and has no address of its own. */
  address: string | null;
  pairedWith: string;
  /** The other side is BNB or a major coin, so its dollar value means something. */
  majorPair: boolean;
  liquidityUsd: number;
  volume24hUsd: number;
  openedAt: string | null;
}

export interface BackstoryFacts {
  token: string;
  name: string | null;
  symbol: string | null;
  now: Date;
  /** The source register's answer: null when it could not be asked. */
  source: { published: boolean } | null;
  createdAt: string | null;
  /** `isContract` null when its code could not be read: then it is named, not labelled. */
  creator: { address: string; isContract: boolean | null; share: number | null } | null;
  /** Largest holders whose balances were read on chain; null when no list could be read. */
  holders: Holder[] | null;
  /** Who supplied the list of largest holders. */
  holderSource: string;
  holderCount: number | null;
  burnedShare: number | null;
  /** Null when the pool list could not be read; empty when there are none. */
  pools: Pool[] | null;
  /** The list of pools was cut short, so its totals are a floor. */
  poolsCapped: boolean;
  /** Whether each public list names this exact address; null when that list could not be read. */
  lists: { pancakeswap: boolean | null; trustwallet: boolean | null };
  /** Links the project gave a directory about itself. */
  links: string[];
  /** Other BNB Chain tokens using the same symbol, with what their active pools hold; null when the search failed. */
  namesakes: Array<{ address: string; liquidityUsd: number }> | null;
}

export interface Finding { topic: string; level: Level; finding: string; source: string; provenance: string }

const DAY = 86_400_000;
export const NEW_TOKEN_DAYS = 30;
const ESTABLISHED_DAYS = 365;
const THIN_LIQUIDITY_USD = 20_000;
const DEEP_LIQUIDITY_USD = 250_000;
/** A namesake this much deeper, and with a real market of its own, makes this token look like the copy. */
const COPY_RATIO = 5;
const REAL_MARKET_USD = 100_000;
/**
 * A pool that trades no more than this share of what it holds in a day. Its
 * money is often parked at prices nobody trades at, so it would not be
 * there for a sale. Slow but working pools trade several times this.
 */
const QUIET_SHARE = 0.001;
/** Quiet money worth a sentence, as a share of all of it. */
const QUIET_WORTH_SAYING = 0.05;

export const BACKSTORY_NOT_CHECKED: readonly string[] = [
  'News, court cases, audits and who the people behind it are. An old, widely held token can still belong to a project that failed.',
  'Whether it can be sold, what tax it takes and what its owner can still do: that is a token safety check, which Touchstone by Pokter makes.',
  'Whether its links are genuine. They are the project’s own words and were not opened.',
  'Who owns each large wallet. One can be an exchange holding for many people, or one person using several.',
  'Whether it is a good investment. Nothing here is financial advice.',
];

const pct = (share: number) => `${share > 0 && share < 0.0005 ? 'under 0.1' : Math.round(share * 1000) / 10}%`;
const usd = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "6 years", "4 months", "3 days": how long ago something was, in one unit. */
export function ageInWords(iso: string, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / DAY));
  if (days >= 365) return count(Math.floor(days / 365), 'year');
  if (days >= 60) return count(Math.floor(days / 30), 'month');
  return days === 0 ? 'less than a day' : count(days, 'day');
}

const SOURCIFY = 'Sourcify';
const DEX = 'DEX Screener';
const REPORTED = 'reported by the source, not checked further';

/** When it was created or, failing that, when its oldest pool found opened. */
const bornAt = (f: BackstoryFacts): string | null => f.createdAt ?? (f.pools ?? []).flatMap((p) => p.openedAt ?? []).sort()[0] ?? null;
const isNew = (f: BackstoryFacts): boolean => {
  const at = bornAt(f);
  return at !== null && f.now.getTime() - Date.parse(at) < NEW_TOKEN_DAYS * DAY;
};

function age(f: BackstoryFacts): Finding {
  const at = bornAt(f);
  if (!at) return { topic: 'Age', level: 'unknown', finding: 'When it was created could not be found.', source: `${SOURCIFY}, ${DEX}`, provenance: 'no source had a date' };
  const days = (f.now.getTime() - Date.parse(at)) / DAY;
  const level: Level = isNew(f) ? 'caution' : days >= ESTABLISHED_DAYS ? 'ok' : 'note';
  const what = f.createdAt ? `Created on ${day(at)}, ${ageInWords(at, f.now)} ago.` : `Its oldest pool found opened on ${day(at)}, ${ageInWords(at, f.now)} ago; the contract is at least that old.`;
  return {
    topic: 'Age', level,
    finding: `${what}${level === 'caution' ? ' Too new to have a track record.' : ''}`,
    source: f.createdAt ? SOURCIFY : DEX,
    provenance: f.createdAt ? 'creation block reported by the source, its time read on BNB Chain' : REPORTED,
  };
}

function code(f: BackstoryFacts): Finding {
  const base = { topic: 'Source code', source: SOURCIFY, provenance: REPORTED };
  if (!f.source) return { ...base, level: 'unknown', finding: 'Whether its source code is published could not be checked.' };
  return f.source.published
    ? { ...base, level: 'ok', finding: 'Its source code is published and matches the contract on chain, so anyone can read what it does.' }
    : { ...base, level: 'note', finding: 'Its source code is not on Sourcify. It may still be published on BscScan, which was not checked.' };
}

function maker(f: BackstoryFacts): Finding {
  const base = { topic: 'Who made it', source: `${SOURCIFY}, ${f.holderSource}` };
  if (!f.creator) return { ...base, level: 'unknown', finding: 'Which address created it could not be found.', provenance: 'no source had it' };
  const { address, isContract, share } = f.creator;
  const provenance = 'address reported by the source, its balance read on BNB Chain';
  if (isContract) return { ...base, level: 'note', finding: `Created through another contract (${address}), such as a token launcher, so the person behind it is not shown.`, provenance };
  const who = `Created by the wallet ${address}`;
  if (share === null) return { ...base, level: 'note', finding: `${who}. What it holds now could not be read.`, provenance: REPORTED };
  if (share >= 0.05) return { ...base, level: 'caution', finding: `${who}, which still holds ${pct(share)} of the supply in circulation and could sell it.`, provenance };
  // In a token's first weeks an empty creator wallet can mean it has already sold.
  return { ...base, level: share < 0.01 && !isNew(f) ? 'ok' : 'note', finding: `${who}, which now holds ${share === 0 ? 'none of it' : `${pct(share)} of the supply in circulation`}. It may have moved tokens to other wallets.`, provenance };
}

function holders(f: BackstoryFacts): Finding {
  const base = { topic: 'Who holds it', source: f.holderSource };
  const held = f.holders?.filter((h) => h.kind !== 'burned') ?? [];
  if (!held.length) return { ...base, level: 'unknown', finding: 'Its largest holders could not be read.', provenance: 'the source had no holder list' };
  const wallets = held.filter((h) => h.kind === 'wallet');
  const largest = wallets[0]?.share ?? 0;
  const together = wallets.reduce((sum, h) => sum + h.share, 0);
  const contract = held.find((h) => h.kind === 'contract');
  // What an unnamed contract does with a large share is not known, so it is never counted in the token's favour.
  const level: Level = largest >= 0.2 || together >= 0.5 ? 'caution' : largest < 0.1 && together < 0.3 && (contract?.share ?? 0) < 0.2 ? 'ok' : 'note';
  const parts = [
    !wallets.length ? 'None of the largest holders is an ordinary wallet.'
      : wallets.length === 1 ? `The largest wallet holds ${pct(largest)} of the supply in circulation.`
      : `The largest wallet holds ${pct(largest)} of the supply in circulation, and the ${wallets.length} largest wallets found hold ${pct(together)} together.`,
    ...(contract && contract.share >= 0.1 ? [`A contract (${contract.address}) holds ${pct(contract.share)}; that can be staking, a lock, a bridge or an exchange.`] : []),
    ...(f.burnedShare !== null && f.burnedShare >= 0.001 ? [`${pct(f.burnedShare)} of all tokens ever made are burned.`] : []),
    ...(f.holderCount ? [`About ${count(f.holderCount, 'address', 'addresses')} hold it, a number that free giveaways can inflate.`] : []),
  ];
  return { ...base, level, finding: parts.join(' '), provenance: 'addresses and holder count reported by the source, every balance read on BNB Chain' };
}

export const isQuiet = (pool: Pick<Pool, 'liquidityUsd' | 'volume24hUsd'>): boolean => pool.volume24hUsd <= pool.liquidityUsd * QUIET_SHARE;

/** What its pools against BNB and major coins hold, those that hardly trade apart. A pool against an unknown token can claim any value. */
export function realLiquidity(pools: readonly Pool[]): { usd: number; volume: number; pools: number; quiet: { usd: number; pools: number } } {
  const major = pools.filter((p) => p.majorPair);
  const [quiet, active] = [major.filter(isQuiet), major.filter((p) => !isQuiet(p))];
  const held = (some: readonly Pool[]) => some.reduce((s, p) => s + p.liquidityUsd, 0);
  return { usd: held(active), volume: major.reduce((s, p) => s + p.volume24hUsd, 0), pools: active.length, quiet: { usd: held(quiet), pools: quiet.length } };
}

function trading(f: BackstoryFacts): Finding {
  const base = { topic: 'Where it trades', source: DEX, provenance: REPORTED };
  if (!f.pools) return { ...base, level: 'unknown', finding: 'Its trading pools could not be read.' };
  const { usd: liquidity, volume, pools, quiet } = realLiquidity(f.pools);
  if (!pools && quiet.pools) return { ...base, level: 'caution', finding: `Its ${count(quiet.pools, 'pool')} against BNB and major coins ${quiet.pools === 1 ? 'holds' : 'hold'} ${usd(quiet.usd)} but hardly ${quiet.pools === 1 ? 'trades' : 'trade'}: ${usd(volume)} in the last day. There may be no working market for it.` };
  if (!pools) return { ...base, level: 'caution', finding: f.pools.length ? `Its ${count(f.pools.length, 'pool')} ${f.pools.length === 1 ? 'pairs' : 'pair'} it only with little-known tokens, so there is no reliable market for it.` : 'DEX Screener lists no trading pool for it on BNB Chain.' };
  const level: Level = liquidity < THIN_LIQUIDITY_USD ? 'caution' : liquidity >= DEEP_LIQUIDITY_USD ? 'ok' : 'note';
  const thin = level === 'caution' ? ' That is thin: a modest sale would move the price a lot.' : '';
  const parked = quiet.usd >= (liquidity + quiet.usd) * QUIET_WORTH_SAYING && quiet.pools
    ? ` Another ${usd(quiet.usd)} sits in ${count(quiet.pools, 'pool')} that hardly ${quiet.pools === 1 ? 'trades' : 'trade'} (under 0.1% of what ${quiet.pools === 1 ? 'it holds' : 'they hold'} in a day), so do not count on it for a sale.`
    : '';
  return {
    ...base, level,
    finding: `${f.poolsCapped ? 'At least ' : ''}${usd(liquidity)} of liquidity across ${count(pools, 'active pool')} against BNB and major coins, with ${usd(volume)} traded in the last day.${thin}${parked}`,
  };
}

function listed(f: BackstoryFacts): Finding {
  const base = { topic: 'Public lists', source: 'PancakeSwap token list, Trust Wallet assets', provenance: 'this exact address looked up in each published list' };
  const on = [f.lists.pancakeswap ? 'PancakeSwap’s token list' : null, f.lists.trustwallet ? 'Trust Wallet’s asset list' : null].filter(Boolean);
  if (on.length) return { ...base, level: 'ok', finding: `This exact address is on ${on.join(' and ')}. A listing shows which token is meant, not that the project is sound.` };
  if (f.lists.pancakeswap === null || f.lists.trustwallet === null) return { ...base, level: 'unknown', finding: 'Not every public list could be read, and it was not on the ones that could.' };
  return { ...base, level: 'note', finding: 'It is on neither PancakeSwap’s token list nor Trust Wallet’s. New and small tokens often are not.' };
}

const IDENTITY = 'The right token';

function identity(f: BackstoryFacts): Finding {
  const base = { topic: IDENTITY, source: DEX, provenance: REPORTED };
  if (!f.namesakes || !f.pools || !f.symbol) return { ...base, level: 'unknown', finding: 'Whether other tokens use the same symbol could not be checked.' };
  if (!f.namesakes.length) return { ...base, level: 'ok', finding: `No other BNB Chain token called ${f.symbol} turned up in a search of traded pairs.` };
  const { usd: own, quiet } = realLiquidity(f.pools);
  const top = f.namesakes.reduce((a, b) => (b.liquidityUsd > a.liquidityUsd ? b : a));
  const others = `${count(f.namesakes.length, 'other BNB Chain token')} called ${f.symbol} turned up`;
  if (top.liquidityUsd >= REAL_MARKET_USD && top.liquidityUsd > (own + quiet.usd) * COPY_RATIO) return { ...base, level: 'caution', finding: `${others}. The one at ${top.address} has far more liquidity (${usd(top.liquidityUsd)}), so this may be a copy. Make sure it is the token you mean.` };
  return own >= top.liquidityUsd
    ? { ...base, level: 'ok', finding: `${others}, and this one has the most liquidity in active pools. Check the address each time you buy.` }
    : { ...base, level: 'note', finding: `${others}. Check the address: ${top.address} has more liquidity in active pools than this one.` };
}

/** Every finding, in the order a reader asks them. */
export const backstoryFindings = (f: BackstoryFacts): Finding[] => [age, code, maker, holders, trading, listed, identity].map((read) => read(f));

/** The answer in a few plain sentences, counted from the findings so the two cannot disagree. */
export function backstoryAnswer(f: BackstoryFacts, findings: readonly Finding[]): string {
  const at = (level: Level) => findings.filter((x) => x.level === level);
  const label = f.name && f.symbol && f.name !== f.symbol ? `${f.name} (${f.symbol})` : (f.symbol ?? f.name ?? 'This token');
  const against = at('caution');
  const unknown = at('unknown');
  return [
    // The one finding that makes the rest beside the point.
    ...(against.some((x) => x.topic === IDENTITY) ? [`Careful: this may be a copy of a better-known token called ${f.symbol}.`] : []),
    `${label}: ${at('ok').length} of ${findings.length} things checked speak for it, ${against.length} against.`,
    against.length ? `Look first at: ${against.map((x) => x.topic.toLowerCase()).join(', ')}.` : 'Nothing checked stands out against it.',
    ...(unknown.length ? [`Not answered: ${unknown.map((x) => x.topic.toLowerCase()).join(', ')}.`] : []),
    'This is its public record only: news, the team and any court cases were not checked, and it is not advice to buy.',
  ].join(' ');
}

const PREDICTION = /\b(?:predict(?:ion|ions)?|forecast|price target|how high|will (?:it|the price) (?:go|pump|moon|rise|fall))\b/i;

/** The one token a brief names, or why it cannot be answered. */
export function readBackstoryBrief(brief: string): { token: string; problem: null } | { token: null; problem: { error: string; need: string } } {
  const named = [...new Set((brief.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g) ?? []).map((a) => a.toLowerCase()))];
  if (!named.length) return { token: null, problem: { error: 'The brief names no token address', need: 'Include the BNB Chain token to research, e.g. "Research the token 0x1234…abcd"' } };
  if (named.length > 1) return { token: null, problem: { error: 'The brief names more than one address', need: 'Name one BNB Chain token per job' } };
  if (PREDICTION.test(brief)) return { token: null, problem: { error: 'This agent does not predict prices', need: 'Ask for the public record of one BNB Chain token: who made it, who holds it and where it trades' } };
  return { token: named[0], problem: null };
}
