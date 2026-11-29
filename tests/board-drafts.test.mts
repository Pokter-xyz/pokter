import assert from 'node:assert/strict';
import test from 'node:test';

import { decodeFunctionData, getAddress, keccak256, stringToBytes, type Address } from 'viem';

import { BOARD_ABI } from '../src/lib/board/contract';
import { DRAFT_TOKENS } from '../src/lib/board/draft-tokens';
import {
  boardDraftCall,
  composeBoardDraft,
  composeDraftTerms,
  DRAFT_BUDGETS,
  DRAFT_LIFETIME_MS,
  draftAnswerer,
  draftLive,
  draftPaymentToken,
  draftRef,
  type Chooser,
} from '../src/lib/board/drafts';
import { BOARD_REQUEST_DAYS } from '../src/lib/board/requests';
import { touchstone } from '../src/lib/house/agents/touchstone';
import { readTouchstoneBrief } from '../src/lib/house/agents/touchstone-math';
import { boardDraftMessage, briefMessage, hireTaskFromRequest, parseBriefContent } from '../src/lib/briefs/model';
import { enabledHireTokens } from '../src/lib/network/tokens';

/*
 * The requests Pokter writes for PokterBoard: a token-safety check of one
 * well-known BNB Chain token, worded a few ways, with a real budget, ready
 * to post from Binance AI Pro with nothing to fill in. What the post
 * commits to must name no poster, differ for every draft, read as a request
 * the routes accept, and be one Touchstone can answer.
 */

const USDT: Address = getAddress('0x55d398326f99059fF775485246999027B3197955');
const ENABLED = enabledHireTokens(`56:${USDT}`);
const BOARD: Address = getAddress('0xF9c882896424e7aA2CD71334FC8D8E95025E69C0');
const NOW = Date.parse('2026-11-29T12:00:00.000Z');

/** A deterministic stand-in for randomness (mulberry32): the same seed gives the same draft. */
function seeded(seed: number): Chooser {
  let state = seed >>> 0;
  return (n) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * n);
  };
}

test('the curated tokens are real addresses, each once, checksummed, and none a stablecoin', () => {
  assert.ok(DRAFT_TOKENS.length >= 25, 'at least 25 tokens');
  for (const token of DRAFT_TOKENS) {
    assert.match(token.address, /^0x[0-9a-fA-F]{40}$/, token.symbol);
    assert.equal(getAddress(token.address), token.address, `${token.symbol} is checksummed`);
    assert.ok(Number.isInteger(token.decimals) && token.decimals > 0 && token.decimals <= 18, token.symbol);
    assert.doesNotMatch(token.symbol, /^(USDT|USDC|USD1|U|BUSD|DAI|FDUSD|TUSD)$/i, `${token.symbol} is not a stablecoin`);
  }
  assert.equal(new Set(DRAFT_TOKENS.map((t) => t.address.toLowerCase())).size, DRAFT_TOKENS.length, 'no address twice');
  assert.equal(new Set(DRAFT_TOKENS.map((t) => t.symbol.toLowerCase())).size, DRAFT_TOKENS.length, 'no symbol twice');
});

test('a draft’s text names no poster and no time, and every draft’s text is its own', () => {
  const draft = composeBoardDraft({ now: NOW, pick: seeded(7), enabled: ENABLED });
  assert.ok(draft);
  assert.equal(draft.poster, null);
  assert.doesNotMatch(draft.text, /Posted by|^At:/m);
  assert.match(draft.text, /^Pokter request for PokterBoard\n/);
  assert.match(draft.text, new RegExp(`\\nRef: ${draft.ref}$`));
  assert.match(draft.ref ?? '', /^PB-[2-9A-HJKMNP-Z]{6}$/);
  assert.equal(draft.briefHash, keccak256(stringToBytes(draft.text)));
  assert.equal(draft.text, boardDraftMessage({ ...draft.content, ref: draft.ref! }));
  assert.notEqual(draft.text, briefMessage({ ...draft.content, poster: '0x0000000000000000000000000000000000000001', postedAt: draft.createdAt }));

  /* The same terms with another reference are another text and another hash. */
  const other = boardDraftMessage({ ...draft.content, ref: 'PB-222222' });
  assert.notEqual(keccak256(stringToBytes(other)), draft.briefHash);
  const hashes = new Set(Array.from({ length: 300 }, (_, i) => composeBoardDraft({ now: NOW, pick: seeded(1000 + i), enabled: ENABLED })!.briefHash));
  assert.equal(hashes.size, 300, 'three hundred drafts, three hundred hashes');
  const refs = new Set(Array.from({ length: 2000 }, () => draftRef()));
  assert.equal(refs.size, 2000, 'references drawn at random do not repeat');
});

test('every draft reads as a request the routes accept: a token-safety check in USDT on BNB Chain', () => {
  const seen = new Map<number, number>();
  for (let i = 0; i < 400; i += 1) {
    const draft = composeBoardDraft({ now: NOW, pick: seeded(i + 1), enabled: ENABLED });
    assert.ok(draft);
    const read = parseBriefContent(draft.content, NOW, ENABLED);
    assert.ok(read.ok, read.ok ? '' : read.error);
    assert.deepEqual(read.content, draft.content, 'stored exactly as the routes read it');
    const { content } = draft;
    assert.equal(content.chainId, 56);
    assert.equal(content.paymentToken, USDT);
    assert.equal(content.category, 'token-safety');
    assert.ok([1, 2].includes(content.deliverDays));
    assert.equal(content.closesAt, null);
    assert.ok(content.acceptance.includes('A Safe, Caution or Avoid verdict with every reason'));
    assert.ok(content.acceptance.includes('The buy and sell tax measured'));
    assert.ok(DRAFT_BUDGETS.some((b) => b.budgetU === content.budgetU), `budget ${content.budgetU}`);
    seen.set(content.budgetU, (seen.get(content.budgetU) ?? 0) + 1);

    /* Touchstone checks the one address the hire task names: it must be a curated token's. */
    const task = hireTaskFromRequest(content);
    const named = new Set((task.match(/0x[0-9a-fA-F]{40}/g) ?? []).map((a) => a.toLowerCase()));
    assert.equal(named.size, 1, 'one address in the task');
    const token = readTouchstoneBrief(task).token;
    assert.ok(token && DRAFT_TOKENS.some((t) => t.address.toLowerCase() === token.toLowerCase()));
  }
  assert.deepEqual([...seen.keys()].sort(), [0.05, 0.1], 'every budget is offered');
});

test('no draft budget is below Touchstone’s price, so every drafted request can get its priced proposal', () => {
  assert.ok(DRAFT_BUDGETS.every((b) => b.budgetU >= touchstone.priceU), `Touchstone signs at ${touchstone.priceU}`);
  const pick = seeded(42);
  const budgets = Array.from({ length: 10_000 }, () => composeDraftTerms({ address: USDT }, pick).budgetU);
  assert.ok(budgets.every((b) => b >= touchstone.priceU));
  const share = budgets.filter((b) => b === 0.1).length / budgets.length;
  assert.ok(share > 0.47 && share < 0.53, `share at 0.1: ${share}`);
  /* With free checks off, what a draft says about Touchstone is its proposal, never "open to other agents". */
  for (const budgetU of new Set(budgets)) {
    assert.equal(draftAnswerer({ budgetU, chainId: 56, paymentToken: USDT }, touchstone.priceU).touchstone, true);
  }
});

test('the call posts exactly the draft’s hash, with an expiry past the draft’s own lifetime, and no value', () => {
  const draft = composeBoardDraft({ now: NOW, pick: seeded(3), enabled: ENABLED });
  assert.ok(draft);
  const call = boardDraftCall(draft, BOARD);
  assert.deepEqual({ ...call, data: undefined }, { binanceChainId: '56', to: BOARD, data: undefined, value: '0' });
  const decoded = decodeFunctionData({ abi: BOARD_ABI, data: call.data });
  assert.equal(decoded.functionName, 'postRequest');
  assert.deepEqual(decoded.args, [draft.briefHash, BigInt(Math.floor((NOW + BOARD_REQUEST_DAYS * 86_400_000) / 1000))]);
  assert.ok(draft.boardExpiry * 1000 > NOW + DRAFT_LIFETIME_MS, 'a post made on the draft’s last day still stands for weeks');
});

test('a draft is kept for a week, and none is written when USDT is not offered', () => {
  const draft = composeBoardDraft({ now: NOW, pick: seeded(5), enabled: ENABLED })!;
  assert.equal(draftLive(draft, NOW + DRAFT_LIFETIME_MS), true);
  assert.equal(draftLive(draft, NOW + DRAFT_LIFETIME_MS + 1), false);
  assert.equal(draftPaymentToken(enabledHireTokens('')), null);
  assert.equal(composeBoardDraft({ now: NOW, enabled: enabledHireTokens('') }), null);
});

test('Touchstone is said to answer only a budget it proposes on', () => {
  const at = (budgetU: number) => draftAnswerer({ budgetU, chainId: 56, paymentToken: USDT }, 0.05);
  assert.equal(at(0.05).touchstone, true);
  assert.equal(at(0.1).label, 'Answered by Touchstone, Pokter’s token-check agent.');
  assert.equal(at(0.02).touchstone, false);
  assert.match(at(0.01).label, /0\.05 USDT or more/);
  assert.doesNotMatch(at(0.01).sentence, /Answered by/);
});

test('while free checks are on, every drafted token check is promised the free check, whatever its budget', () => {
  for (const budgetU of [0.01, 0.02, 0.05, 0.1]) {
    const said = draftAnswerer({ budgetU, chainId: 56, paymentToken: USDT }, 0.05, true);
    assert.equal(said.touchstone, true);
    assert.match(said.label, /checks the token for free/);
    assert.match(said.sentence, /for free[\s\S]*Nobody is hired and nothing is paid\./);
  }
});
