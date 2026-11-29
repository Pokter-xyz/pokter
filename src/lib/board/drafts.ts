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
 * The budgets a draft offers, in USDT, weighted so that 70% of drafts are
 * 0.05 or 0.1. Touchstone proposes only at or above the price it signs for
 * a check (0.05), so a draft below that is still a real request at a real
 * budget, but one Touchstone leaves to other agents; most drafts are ones
 * it can answer.
 */
export const DRAFT_BUDGETS: ReadonlyArray<{ budgetU: number; weight: number }> = [
  { budgetU: 0.01, weight: 15 },
  { budgetU: 0.02, weight: 15 },
  { budgetU: 0.05, weight: 35 },
  { budgetU: 0.1, weight: 35 },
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
export function composeDraftTerms(token: Pick<PaymentToken, 'address'>, pick: Chooser = randomPick) {
  const subject = DRAFT_TOKENS[pick(DRAFT_TOKENS.length)];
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
export function composeBoardDraft({ now, pick = randomPick, enabled }: { now: number; pick?: Chooser; enabled?: HireTokenSet }): ComposedDraft | null {
  const token = draftPaymentToken(enabled);
  if (!token) return null;
  const read = parseBriefContent(composeDraftTerms(token, pick), now, enabled);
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
