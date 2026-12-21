import { encodeFunctionData, keccak256, stringToBytes, type Address, type Hex } from 'viem';

import { boardDraftMessage, parseBriefContent, requestAmountLabel, type BriefContent } from '@/lib/briefs/model';
import { offeredTokens, type HireTokenSet, type PaymentToken } from '@/lib/network/tokens';
import { BOARD_CHAIN_ID } from './contract';
import { DRAFT_TOKENS, type DraftToken } from './draft-tokens';
import { boardPostCall, boardRequestExpiry } from './requests';

/**
 * Requests Pokter writes for PokterBoard, ready to post with nothing to fill in.
 *
 * Posting on the board from Binance AI Pro took a form: a title, a task, a
 * budget, and the poster's own wallet address, because the text a post
 * commits to named the poster. Here Pokter writes the request: a token
 * safety check of one well-known BNB Chain token (`DRAFT_TOKENS`), worded
 * a few ways, with a real budget, so Touchstone, Pokter's token-check
 * agent, can answer it. The person reads it before posting, posts it from
 * their own Agent ID wallet, and hires nobody unless they choose to.
 *
 * Two kinds, both kept in the draft store (`board_drafts` in briefs.db) and
 * published once the board's own event shows the post:
 *
 * - a draft whose text names no poster (`boardDraftMessage`), for a page
 *   that does not know the wallet: whoever posts it is the poster;
 * - a request prepared for one wallet (`prepareBoardRequest`), for an
 *   assistant that fetched it with the wallet's address: its text is the
 *   ordinary signed-request text, naming that wallet.
 *
 * Nothing here reads the chain or the store, and randomness is passed in,
 * so the wording, the budget and the call are tested without either.
 */

/** How long a draft or a prepared request is kept for its post: friends post over several days. */
export const DRAFT_LIFETIME_MS = 7 * 86_400_000;
/** How much longer an unused one is kept before it is deleted, so a post read late by the sweep still finds it. */
export const DRAFT_PRUNE_GRACE_MS = 86_400_000;

/** A whole number in [0, n). Tests pass their own. */
export type Chooser = (n: number) => number;

export const randomPick: Chooser = (n) => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return value[0] % n;
};

/*
 * The budgets a draft offers, in USDT, one as likely as the other. Neither
 * is below the price Touchstone signs for a check (0.05), the least it
 * proposes at, so every drafted request gets a priced proposal its poster
 * can hire, and never sits on the board with no agent able to answer it.
 */
export const DRAFT_BUDGETS: ReadonlyArray<{ budgetU: number; weight: number }> = [
  { budgetU: 0.05, weight: 1 },
  { budgetU: 0.1, weight: 1 },
];

const TITLES: ReadonlyArray<(t: DraftToken) => string> = [
  (t) => `Is ${t.symbol} safe to buy on BNB Chain?`,
  (t) => `Check ${t.symbol} before I buy: owner powers, taxes and liquidity`,
  (t) => `Honeypot and tax check for ${t.symbol} on BNB Chain`,
  (t) => `Safety check on ${t.symbol} before a buy`,
  (t) => `What can the owner of ${t.symbol} still change? Check before I buy`,
];

/* Each names the token's contract exactly once: Touchstone checks the one address a brief names. */
const BRIEFS: ReadonlyArray<(t: DraftToken) => string> = [
  (t) =>
    `Is ${t.symbol} on BNB Chain safe to buy? Check the token at ${t.address}: whether it can be sold after a buy, the real buy and sell tax, what its owner can still change, and how deep its liquidity is.`,
  (t) =>
    `Check the BNB Chain token ${t.symbol} (${t.address}) before I buy it. I want to know whether it is a honeypot, what it takes in tax on a buy and on a sell, whether the owner has renounced control or can still mint, blacklist, change fees or pause trading, whether the contract can be upgraded, and how much liquidity backs it.`,
  (t) =>
    `Run a token safety check on ${t.address}, the ${t.symbol} contract on BNB Chain mainnet. Simulate a buy and a sell to measure the taxes, list the owner's powers, say whether it is upgradable, and report its PancakeSwap liquidity and how much of it is burned.`,
  (t) =>
    `Before I trade ${t.symbol} on BNB Chain, look at its contract ${t.address}: can the owner mint, blacklist wallets, raise fees or pause trading, can the contract be upgraded, what are the buy and sell taxes, and is the liquidity burned?`,
];

const ALWAYS_DONE_WHEN = ['A Safe, Caution or Avoid verdict with every reason', 'The buy and sell tax measured'];
const MORE_DONE_WHEN = [
  'Whether the owner is renounced, and which powers they keep',
  'Whether the contract can be upgraded',
  'How deep the liquidity is, and how much of it is burned',
  'The block each reading was taken at',
];
const FAIL_SIGNALS = ['A verdict with no reasons', 'Taxes guessed from the code instead of measured', 'A check of a different contract'];

/** Some of `from`, in their own order: `count` of them, chosen by `pick`. */
function someOf<T>(from: readonly T[], count: number, pick: Chooser): T[] {
  const left = [...from.keys()];
  const chosen = new Set<number>();
  while (chosen.size < count && left.length > 0) chosen.add(left.splice(pick(left.length), 1)[0]);
  return from.filter((_, i) => chosen.has(i));
}

function weighted<T extends { weight: number }>(from: readonly T[], pick: Chooser): T {
  let r = pick(from.reduce((sum, item) => sum + item.weight, 0));
  for (const item of from) {
    if (r < item.weight) return item;
    r -= item.weight;
  }
  return from[from.length - 1];
}

/** The token drafts are priced in: USDT, as Pokter offers it for hiring on BNB Chain; null when it is not offered. */
export function draftPaymentToken(enabled?: HireTokenSet): PaymentToken | null {
  return offeredTokens(BOARD_CHAIN_ID, enabled).find((token) => token.symbol === 'USDT') ?? null;
}

/**
 * A request's terms, as a poster would send them to `parseBriefContent`: a
 * token-safety check of one curated token, in one of a few wordings, with a
 * budget from `DRAFT_BUDGETS` in `token`, delivered in a day or two.
 */
export function composeDraftTerms(token: Pick<PaymentToken, 'address'>, pick: Chooser = randomPick, avoid: ReadonlySet<string> = new Set()) {
  /* A token someone was given lately is left for later, until every token has been given once. */
  const fresh = DRAFT_TOKENS.filter((t) => !avoid.has(t.address.toLowerCase()));
  const from = fresh.length > 0 ? fresh : DRAFT_TOKENS;
  const subject = from[pick(from.length)];
  return {
    title: TITLES[pick(TITLES.length)](subject),
    brief: BRIEFS[pick(BRIEFS.length)](subject),
    acceptance: [...ALWAYS_DONE_WHEN, ...someOf(MORE_DONE_WHEN, 1 + pick(2), pick)],
    failSignals: someOf(FAIL_SIGNALS, 1 + pick(2), pick),
    budgetU: weighted(DRAFT_BUDGETS, pick).budgetU,
    paymentToken: token.address,
    chainId: BOARD_CHAIN_ID,
    deliverDays: 1 + pick(2),
    category: 'token-safety',
  };
}

/* ---------- Requests in the other categories ---------- */

/**
 * The kinds of request Pokter writes, one per category a house agent of
 * Pokter's answers on BNB Chain mainnet. Token checks were the only kind,
 * which made a board of near-identical requests; each of the others is
 * written so its agent can do all of it, and is answered by that agent's
 * signed proposal the way Touchstone answers a token check.
 *
 * Health factor and rebalancing read the poster's own position, so they are
 * written only for a wallet that has one (`POSITION_DRAFT_CATEGORIES`): a
 * request about a loan the poster does not have would be paid for and
 * answered with "no position".
 */
export const DRAFT_CATEGORIES = ['token-safety', 'yield', 'grid-trading', 'health-factor', 'rebalancing'] as const;
export type DraftCategory = (typeof DRAFT_CATEGORIES)[number];

/** Written for any wallet: they ask about public markets, not the poster's holdings. */
export const OPEN_DRAFT_CATEGORIES: readonly DraftCategory[] = ['token-safety', 'yield', 'grid-trading'];

/** Written only for a wallet holding the position they read. */
export const POSITION_DRAFT_CATEGORIES = { 'health-factor': 'venus', rebalancing: 'pancake-v3' } as const satisfies Partial<Record<DraftCategory, string>>;
export type PositionKind = (typeof POSITION_DRAFT_CATEGORIES)[keyof typeof POSITION_DRAFT_CATEGORIES];

export function isDraftCategory(value: string | null | undefined): value is DraftCategory {
  return !!value && (DRAFT_CATEGORIES as readonly string[]).includes(value);
}

/**
 * Who answers each kind, in the words the replies use, and the least it
 * proposes at. Held equal to each agent's own definition by a test; kept as
 * plain values here because this module is read by routes that should not
 * load the agents' chain clients.
 */
export const DRAFT_ANSWERERS: Readonly<Record<DraftCategory, { name: string; role: string; priceU: number; kind: string }>> = {
  'token-safety': { name: 'Touchstone', role: 'token-check agent', priceU: 0.05, kind: 'a safety check of a token before you buy it' },
  yield: { name: 'Cresthold', role: 'yield agent', priceU: 0.1, kind: 'where a stablecoin amount earns the most on Venus, after costs' },
  'grid-trading': { name: 'Gridloom', role: 'grid-planning agent', priceU: 0.08, kind: 'a grid trading plan for a pair on PancakeSwap' },
  'health-factor': { name: 'Brinkwatch', role: 'Venus health-factor agent', priceU: 0.1, kind: 'how close your own Venus loan is to liquidation' },
  rebalancing: { name: 'Centreline', role: 'PancakeSwap liquidity agent', priceU: 0.1, kind: 'whether your own PancakeSwap v3 positions are still in range' },
};

/** Budgets for the kinds other than token checks: never below the agent's price, so each gets a proposal it can hire. */
const CATEGORY_BUDGETS: ReadonlyArray<{ budgetU: number; weight: number }> = [
  { budgetU: 0.1, weight: 1 },
  { budgetU: 0.15, weight: 1 },
];

const STABLES = ['USDT', 'USDC', 'FDUSD'] as const;
const YIELD_AMOUNTS = [100, 250, 500, 1000, 2500];
const HOLD_DAYS = [30, 60, 90];
const NOW_EARNING = [2, 3, 4];

/*
 * Cresthold reads the first amount-and-stablecoin in the task, the first
 * "N days" and any "earning N%": so each brief names the amount once, before
 * any other figure, and the lines it is hired with name no amount at all.
 */
const YIELD_TITLES: ReadonlyArray<(a: number, c: string, d: number) => string> = [
  (a, c) => `Where should ${a} ${c} earn the most on BNB Chain?`,
  (a, c, d) => `Best net yield for ${a} ${c} over ${d} days`,
  (a, c) => `Is there a better Venus market for my ${a} ${c}?`,
  (a, c) => `Put ${a} idle ${c} to work on Venus, after costs`,
];
const YIELD_BRIEFS: ReadonlyArray<(a: number, c: string, d: number, now: number) => string> = [
  (a, c, d) => `I have ${a} ${c} on BNB Chain sitting idle. Where on Venus Core Pool would it earn the most over ${d} days, after the swap and gas it takes to move it there?`,
  (a, c, d, now) => `My ${a} ${c} is currently earning ${now}%. Over ${d} days, is there a Venus Core market that beats it by at least 0.5 points once swap costs and gas are counted?`,
  (a, c, d) => `Find the best net yield for ${a} ${c} held ${d} days on BNB Chain: compare every Venus Core stablecoin market at this size, including the swap if the best one is another stablecoin.`,
];
const YIELD_DONE = ['The best Venus Core market by net APR at this size, or a clear decline', 'Swap cost and gas counted in the net figure'];
const YIELD_MORE = ['The runner-up and every market compared', 'The supply rate after this deposit, not before it', 'The block every figure was read at', 'How much of each market can be withdrawn today'];
const YIELD_FAIL = ['A headline APY with no costs taken off', 'A market that cannot take this amount', 'Rates with no source or block'];

const GRID_BASES = ['BNB', 'ETH', 'BTC', 'CAKE'] as const;
const GRID_BUDGETS = [200, 500, 1000, 2500];
const GRID_DAYS = [7, 14];
const GRID_BANDS = [8, 10, 12];

/*
 * Gridloom reads the first of BNB, ETH, BTC or CAKE in the task, the first
 * amount in USDT, a "±N%" band and the first "N days": so each brief names
 * its asset before anything else (never after "BNB Chain"), and no line
 * holds a range such as "7 to 14" that would read as a price band.
 */
const GRID_TITLES: ReadonlyArray<(b: string, u: number, d: number) => string> = [
  (b, u) => `Grid plan for ${b}/USDT with ${u} USDT`,
  (b) => `Does a ${b} grid still pay after fees?`,
  (b, _u, d) => `Plan a ${d}-day ${b} grid on PancakeSwap`,
];
const GRID_BRIEFS: ReadonlyArray<(b: string, u: number, d: number, band: number) => string> = [
  (b, u, d) => `Plan a grid for ${b} against USDT with ${u} USDT over the next ${d} days, on BNB Chain: size the range from recent volatility, and give every level, the order at each, the setup swap and the net per round trip after PancakeSwap fees.`,
  (b, u, d, band) => `I want a ${b}/USDT grid with ${u} USDT, ±${band}% around today's price, for ${d} days. Is the step wide enough to clear the pool fee, what does each round trip net, and what would I hold if price leaves the range?`,
  (b, u) => `Should I set up a grid on ${b} with ${u} USDT? Plan it from the last week of price moves on PancakeSwap: the range, the levels and their orders, and the profit per round trip net of fees.`,
];
const GRID_DONE = ['A range with its basis, and every level with its order', 'The net per round trip after the pool fee'];
const GRID_MORE = ['The swap needed to set the grid up', 'What I would hold if price leaves the range', 'The pool and block the price was read from'];
const GRID_FAIL = ['A step too narrow to clear the fee twice', 'A range with no basis given', 'A plan that places or signs any order'];

/* Brinkwatch and Centreline read the first address in the task: the poster's own, and the only one named. */
const HEALTH_TITLES = ['How close is my Venus loan to liquidation?', 'Check my Venus health factor before prices move', 'What repay would bring my Venus health factor back up?'];
const HEALTH_BRIEFS: ReadonlyArray<(w: string) => string> = [
  (w) => `Venus health factor for ${w} and the repay that restores 1.5. I want each market's collateral and debt, and how far prices can fall before this position is liquidated.`,
  (w) => `How close is the Venus Core Pool position of ${w} to liquidation? Give the health factor, collateral and debt in each market, the price drop that would liquidate it, and what to repay or add to get back to a health factor of 1.5.`,
];
const HEALTH_DONE = ['The health factor, read from Venus itself', 'Collateral and debt in every market'];
const HEALTH_MORE = ['The price drop that would liquidate the position', 'The repay or added collateral that restores the target', 'The block every figure was read at'];
const HEALTH_FAIL = ['Figures from anywhere but Venus contracts', 'A different wallet checked', 'Advice to sign or move anything'];

const RANGE_TITLES = ['Are my PancakeSwap v3 positions still in range?', 'Should I re-centre my PancakeSwap liquidity?', 'Range check on my PancakeSwap v3 liquidity'];
const RANGE_BRIEFS: ReadonlyArray<(w: string) => string> = [
  (w) => `PancakeSwap V3 range check and re-centre plan for the positions of ${w}: is each one in range and earning, how far must price move to re-enter, what does it hold, what fees are uncollected, and what would re-centring take?`,
  (w) => `Check the PancakeSwap v3 liquidity positions of ${w}, including any staked in the farm. For each, say whether it is in range, its value and uncollected fees, and give a same-width re-centre plan on today's price.`,
];
const RANGE_DONE = ['Every position, in or out of range', 'Uncollected fees for each'];
const RANGE_MORE = ['How far price must move to re-enter', "A same-width re-centre plan on today's price", 'The block the positions were read at'];
const RANGE_FAIL = ['Positions of a different wallet', 'A plan that signs or moves anything', 'Missing positions staked in the farm'];

const one = <T,>(from: readonly T[], pick: Chooser): T => from[pick(from.length)];

/**
 * A request's terms in any of the kinds Pokter writes, as a poster would
 * send them to `parseBriefContent`. Health factor and rebalancing need the
 * wallet they read, which is the poster's own; null when it is missing.
 */
export function composeCategoryTerms(
  category: DraftCategory,
  token: Pick<PaymentToken, 'address'>,
  { pick = randomPick, wallet, avoidTokens }: { pick?: Chooser; wallet?: string | null; avoidTokens?: ReadonlySet<string> } = {},
) {
  if (category === 'token-safety') return composeDraftTerms(token, pick, avoidTokens);
  const common = { paymentToken: token.address, chainId: BOARD_CHAIN_ID, deliverDays: 1 + pick(2), category };
  const budgetU = weighted(CATEGORY_BUDGETS, pick).budgetU;
  if (category === 'yield') {
    const [a, c, d, now] = [one(YIELD_AMOUNTS, pick), one(STABLES, pick), one(HOLD_DAYS, pick), one(NOW_EARNING, pick)];
    return {
      ...common,
      title: one(YIELD_TITLES, pick)(a, c, d),
      brief: one(YIELD_BRIEFS, pick)(a, c, d, now),
      acceptance: [...YIELD_DONE, ...someOf(YIELD_MORE, 1 + pick(2), pick)],
      failSignals: someOf(YIELD_FAIL, 1 + pick(2), pick),
      budgetU,
    };
  }
  if (category === 'grid-trading') {
    const [b, u, d, band] = [one(GRID_BASES, pick), one(GRID_BUDGETS, pick), one(GRID_DAYS, pick), one(GRID_BANDS, pick)];
    return {
      ...common,
      title: one(GRID_TITLES, pick)(b, u, d),
      brief: one(GRID_BRIEFS, pick)(b, u, d, band),
      acceptance: [...GRID_DONE, ...someOf(GRID_MORE, 1 + pick(2), pick)],
      failSignals: someOf(GRID_FAIL, 1 + pick(2), pick),
      budgetU,
    };
  }
  if (!wallet) return null;
  const [titles, briefs, done, more, fail] =
    category === 'health-factor'
      ? [HEALTH_TITLES, HEALTH_BRIEFS, HEALTH_DONE, HEALTH_MORE, HEALTH_FAIL]
      : [RANGE_TITLES, RANGE_BRIEFS, RANGE_DONE, RANGE_MORE, RANGE_FAIL];
  return {
    ...common,
    title: one(titles, pick),
    brief: one(briefs, pick)(wallet),
    acceptance: [...done, ...someOf(more, 1 + pick(2), pick)],
    failSignals: someOf(fail, 1 + pick(2), pick),
    budgetU,
  };
}

/**
 * Which kind to write for a wallet.
 *
 * - The kind the holder asked for, when it can be written for them.
 * - Otherwise one about a position the holder has, since a question about
 *   their own loan or liquidity is the most real request there is.
 * - Otherwise whichever of the kinds open to anyone has been written least
 *   lately, so the board does not fill with one kind.
 */
export function chooseDraftCategory({
  asked,
  eligible,
  recent,
  pick = randomPick,
}: {
  asked?: DraftCategory | null;
  eligible: readonly DraftCategory[];
  recent: readonly (string | null | undefined)[];
  pick?: Chooser;
}): DraftCategory | null {
  if (eligible.length === 0) return null;
  if (asked && eligible.includes(asked)) return asked;
  const owned = eligible.filter((c) => c in POSITION_DRAFT_CATEGORIES);
  if (owned.length > 0) return one(owned, pick);
  const counts = new Map(eligible.map((c) => [c, recent.filter((r) => r === c).length]));
  const least = Math.min(...counts.values());
  return one(eligible.filter((c) => counts.get(c) === least), pick);
}

/**
 * The kinds this deployment writes: `BOARD_DRAFT_CATEGORIES`, a comma list,
 * or every kind when unset. A kind whose agent stops proposing can be
 * switched off without a release, so no request is written that nobody
 * answers.
 */
export function enabledDraftCategories(raw: string | undefined): DraftCategory[] {
  if (!raw || !raw.trim()) return [...DRAFT_CATEGORIES];
  const named = raw.split(',').map((s) => s.trim()).filter(isDraftCategory);
  return named.length > 0 ? [...new Set(named)] : ['token-safety'];
}

/**
 * The dollar token a request is priced in for a wallet.
 *
 * Every drafted request was priced in USDT, and on 10 Dec 29 of 31 posters
 * held none, so the agents that answered could not be paid. A wallet that
 * holds enough of another dollar token the escrow takes, to cover the price
 * the kind's agent signs, is given a request in that token instead: the
 * fallback (USDT) when it covers the price, else the largest holding that
 * does, else the fallback, which the hire's balance check then explains.
 */
export function draftTokenFor<T extends { address: string; decimals: number }>(
  fallback: T,
  held: ReadonlyArray<{ token: T; balance: bigint }>,
  priceU: number,
): T {
  /* In millionths, so a price like 0.05 is exact for any token of six or more decimals. */
  const micro = BigInt(Math.round(priceU * 1_000_000));
  const needed = (t: T) => (t.decimals >= 6 ? micro * 10n ** BigInt(t.decimals - 6) : micro / 10n ** BigInt(6 - t.decimals));
  const covers = (h: { token: T; balance: bigint }) => h.balance >= needed(h.token);
  const scaled = (h: { token: T; balance: bigint }) => h.balance * 10n ** BigInt(36 - h.token.decimals);
  const own = held.find((h) => h.token.address.toLowerCase() === fallback.address.toLowerCase());
  if (own && covers(own)) return fallback;
  const enough = held.filter(covers);
  if (enough.length === 0) return fallback;
  return enough.reduce((a, b) => (scaled(b) > scaled(a) ? b : a)).token;
}

/** The token-check address a drafted token check names, lowercased; null for any other kind. */
export function draftTokenOf(content: Pick<BriefContent, 'brief' | 'category'>): string | null {
  if (content.category !== 'token-safety') return null;
  return DRAFT_TOKENS.find((t) => content.brief.includes(t.address))?.address.toLowerCase() ?? null;
}

/* No 0, 1, I, L or O, so a reference read aloud or retyped is not misread. */
const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** A draft's reference, such as "PB-7K2F9Q": what makes its text, and so its hash, its own. */
export function draftRef(pick: Chooser = randomPick): string {
  return `PB-${Array.from({ length: 6 }, () => REF_ALPHABET[pick(REF_ALPHABET.length)]).join('')}`;
}

/** A request waiting for its post on the board, as the draft store keeps it. */
export interface BoardDraft {
  id: string;
  /**
   * The wallet it was prepared for, which its text names; null for a draft
   * whose text names no poster, which becomes the request of whichever
   * wallet posts it first.
   */
  poster: Address | null;
  /** The reference line of a draft that names no poster; null for one prepared for a wallet. */
  ref: string | null;
  content: BriefContent;
  /** The exact text the post commits to. Its keccak256 is `briefHash`. */
  text: string;
  briefHash: Hex;
  /** For one prepared for a wallet, the time its text carries, and so the request's `postedAt`; null for a draft. */
  postedAt: string | null;
  /** When the post stops standing on the board, in seconds: the expiry written into its call. */
  boardExpiry: number;
  createdAt: string;
  status: 'open' | 'posted';
  /** The request it is published as: a digest of its text (`briefIdFor`), the same before and after the post. */
  requestId: string;
}

/** A poster-less draft before it has an id: its terms, the text and hash its post commits to, and its expiry. */
export type ComposedDraft = Omit<BoardDraft, 'id' | 'requestId' | 'status'>;

/**
 * A draft that names no poster, ready to store: terms from
 * `composeDraftTerms`, read exactly as the request routes read them, and
 * the text, hash and board expiry its post commits to. The expiry follows
 * `boardPostRequestCall`: a request with no closing date stands
 * `BOARD_REQUEST_DAYS`, well past the draft's own lifetime.
 */
export function composeBoardDraft({
  now,
  pick = randomPick,
  enabled,
  category = 'token-safety',
  avoidTokens,
}: {
  now: number;
  pick?: Chooser;
  enabled?: HireTokenSet;
  /** One of the kinds open to anyone: a draft names no poster, so it cannot be about a poster's position. */
  category?: (typeof OPEN_DRAFT_CATEGORIES)[number];
  avoidTokens?: ReadonlySet<string>;
}): ComposedDraft | null {
  const token = draftPaymentToken(enabled);
  if (!token) return null;
  const terms = composeCategoryTerms(category, token, { pick, avoidTokens });
  if (!terms) return null;
  const read = parseBriefContent(terms, now, enabled);
  if (!read.ok) throw new Error(`A drafted request did not read as one: ${read.error}`);
  const ref = draftRef(pick);
  const text = boardDraftMessage({ ...read.content, ref });
  return {
    poster: null,
    ref,
    content: read.content,
    text,
    briefHash: keccak256(stringToBytes(text)),
    postedAt: null,
    boardExpiry: Number(boardRequestExpiry(read.content, now)),
    createdAt: new Date(now).toISOString(),
  };
}

/** The unsigned board call that posts a draft: `postRequest(briefHash, expiry)`, with no value. */
export function boardDraftCall(draft: Pick<BoardDraft, 'briefHash' | 'boardExpiry'>, board: Address): { binanceChainId: string; to: Address; data: Hex; value: '0' } {
  const call = boardPostCall(draft.briefHash, BigInt(draft.boardExpiry), board);
  return { binanceChainId: String(BOARD_CHAIN_ID), to: board, data: encodeFunctionData({ abi: call.abi, functionName: call.functionName, args: call.args }), value: '0' };
}

/** Whether a draft is still kept for its post at this time. */
export function draftLive(draft: Pick<BoardDraft, 'createdAt'>, at: number): boolean {
  return at <= Date.parse(draft.createdAt) + DRAFT_LIFETIME_MS;
}

/**
 * Who answers a drafted request, in the words the page (`label`) and the
 * plain-text reply (`sentence`) use.
 *
 * While free checks are on (`HOUSE_FREE_CHECKS`), a token check posted on
 * PokterBoard gets Touchstone's free, read-only check whatever its budget,
 * and Touchstone sends no paid proposal on it. With them off, Touchstone
 * proposes at or above the price it signs, so a budget below that is said
 * to be left to other agents rather than promised an answer it will not get.
 */
export function draftAnswerer(
  content: Pick<BriefContent, 'budgetU' | 'chainId' | 'paymentToken'>,
  touchstonePriceU: number,
  freeChecks = false,
): { touchstone: boolean; label: string; sentence: string } {
  if (freeChecks) {
    return {
      touchstone: true,
      label: 'Touchstone, Pokter’s token-check agent, checks the token for free.',
      sentence: 'Once it is posted, Touchstone, Pokter’s own token-check agent, checks the token for free and puts its verdict on the request within about ten minutes. Nobody is hired and nothing is paid.',
    };
  }
  const price = requestAmountLabel(content, touchstonePriceU);
  if (content.budgetU >= touchstonePriceU) {
    return {
      touchstone: true,
      label: 'Answered by Touchstone, Pokter’s token-check agent.',
      sentence: `Touchstone, Pokter’s token-check agent, proposes to check the token for ${price}, and you hire it only if you choose to.`,
    };
  }
  return {
    touchstone: false,
    label: `Open to any token-check agent. Touchstone, Pokter’s own, proposes on budgets of ${price} or more.`,
    sentence: `Touchstone, Pokter’s own token-check agent, proposes only on budgets of ${price} or more, so this one is open to other agents.`,
  };
}

/**
 * Who answers a drafted request of any kind: Touchstone's words for a token
 * check (`draftAnswerer`), and for the others the agent that proposes on
 * that kind, which always can, since no draft is budgeted below its price.
 */
export function categoryAnswerer(
  content: Pick<BriefContent, 'budgetU' | 'chainId' | 'paymentToken' | 'category'>,
  freeChecks = false,
): { touchstone: boolean; label: string; sentence: string } {
  const category = isDraftCategory(content.category) ? content.category : 'token-safety';
  const who = DRAFT_ANSWERERS[category];
  if (category === 'token-safety') return draftAnswerer(content, who.priceU, freeChecks);
  const price = requestAmountLabel(content, who.priceU);
  return {
    touchstone: false,
    label: `Answered by ${who.name}, Pokter’s ${who.role}.`,
    sentence: `${who.name}, Pokter’s ${who.role}, proposes to do it for ${price}, and you hire it only if you choose to.`,
  };
}
