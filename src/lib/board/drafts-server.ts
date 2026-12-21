import 'server-only';

import { getAddress, keccak256, stringToBytes, type Address, type Hex } from 'viem';

import { parseBriefContent, type Brief } from '@/lib/briefs/model';
import { announceRequest, briefIdFor } from '@/lib/briefs/publish';
import { getBriefStore } from '@/lib/briefs/store';
import { touchstone } from '@/lib/house/agents/touchstone';
import { offeredTokens, type HireTokenSet, type PaymentToken } from '@/lib/network/tokens';
import { BOARD_CHAIN_ID } from './contract';
import type { BoardEvent } from './activity';
import {
  boardDraftCall,
  chooseDraftCategory,
  composeBoardDraft,
  composeCategoryTerms,
  DRAFT_ANSWERERS,
  DRAFT_CATEGORIES,
  draftTokenFor,
  draftTokenOf,
  enabledDraftCategories,
  OPEN_DRAFT_CATEGORIES,
  POSITION_DRAFT_CATEGORIES,
  type DraftCategory,
  type PositionKind,
  draftLive,
  draftPaymentToken,
  DRAFT_LIFETIME_MS,
  DRAFT_PRUNE_GRACE_MS,
  randomPick,
  type BoardDraft,
  type Chooser,
} from './drafts';
import { prepareBoardRequest, publishBoardRequest, recordBoardRequest, RECORD_WINDOW_MS, type CheckedBoardPost, type RecordStore, type Refusal } from './new-request';
import { boardRequestText, readBoardRequestTx } from './requests';
import { boardBlockTime, findBoardRequestTransaction, holdsAgentId, readBoardTransaction, type BoardTransaction } from './server';

/**
 * Requests Pokter wrote for PokterBoard (`board/drafts.ts`), kept until
 * their post shows up and then published as their poster's own.
 *
 * A post is found two ways. The sweep reads the board's events about every
 * ten minutes (`indexBoardActivity`), and every post whose hash is a kept
 * draft's is published there (`publishBoardDraftPosts`), so nobody has to
 * open Pokter after posting. A page that made a draft asks as well
 * (`boardDraftStatus`), for an answer within seconds. Either way the request
 * is published once, by the same code as a request recorded from its
 * transaction (`publishBoardRequest`), with its post as its proof.
 */

/** The price Touchstone signs for a token check: a draft budgeted below it is one Touchstone leaves to other agents. */
export const TOUCHSTONE_PRICE_U = touchstone.priceU;

/**
 * How long a wallet keeps being given the same prepared request. Its text
 * carries the time it was prepared, which becomes the request's posted
 * time, so one prepared days before its post would be published as days
 * old. Within a day, as the record step itself allows, a fetch again finds
 * the same request and its hash; after that a fresh one is prepared, and
 * the earlier one is still published if it was posted.
 */
export const WALLET_REUSE_MS = RECORD_WINDOW_MS;

export type DraftStore = RecordStore &
  Pick<ReturnType<typeof getBriefStore>, 'addBoardDraft' | 'boardDraft' | 'openBoardDraftsByHash' | 'latestBoardDraftFor' | 'markBoardDraftPosted'> &
  Partial<Pick<ReturnType<typeof getBriefStore>, 'recentBoardDrafts'>>;

/** What was handed out over the draft lifetime: each kind written, and the token checks' tokens, so neither repeats sooner than it must. */
function lately(store: DraftStore, now: number): { categories: Array<string | null | undefined>; tokens: Set<string> } {
  const recent = store.recentBoardDrafts?.(iso(now - DRAFT_LIFETIME_MS)) ?? [];
  return {
    categories: recent.map((d) => d.content.category),
    tokens: new Set(recent.map((d) => draftTokenOf(d.content)).filter((t): t is string => !!t)),
  };
}

const iso = (at: number) => new Date(at).toISOString();
const prunedBefore = (now: number) => iso(now - DRAFT_LIFETIME_MS - DRAFT_PRUNE_GRACE_MS);

/* A unique hash or reference already kept: written again with a new one. */
const isConflict = (error: unknown) => error instanceof Error && /UNIQUE constraint failed/i.test(error.message);

/**
 * Write `count` drafts whose text names no poster, each with its own
 * reference and so its own hash. Null when no draft can be priced: USDT is
 * not offered for hiring on BNB Chain here.
 */
export function createBoardDrafts(
  count: number,
  deps: { store?: DraftStore; now?: number; pick?: Chooser; enabled?: HireTokenSet; categories?: readonly DraftCategory[] } = {},
): BoardDraft[] | null {
  const store = deps.store ?? getBriefStore();
  const now = deps.now ?? Date.now();
  const pick = deps.pick ?? randomPick;
  const open = (deps.categories ?? enabledDraftCategories(process.env.BOARD_DRAFT_CATEGORIES)).filter((c) => OPEN_DRAFT_CATEGORIES.includes(c));
  const seen = lately(store, now);
  const drafts: BoardDraft[] = [];
  for (let i = 0; i < count; i += 1) {
    const category = chooseDraftCategory({ eligible: open.length > 0 ? open : ['token-safety'], recent: seen.categories, pick }) ?? 'token-safety';
    for (let attempt = 0; ; attempt += 1) {
      const composed = composeBoardDraft({ now, pick, enabled: deps.enabled, category, avoidTokens: seen.tokens });
      if (!composed) return null;
      const draft: BoardDraft = { ...composed, id: crypto.randomUUID(), status: 'open', requestId: briefIdFor(composed.text) };
      try {
        store.addBoardDraft(draft, prunedBefore(now));
        drafts.push(draft);
        seen.categories.push(category);
        const handed = draftTokenOf(draft.content);
        if (handed) seen.tokens.add(handed);
        break;
      } catch (error) {
        if (!isConflict(error) || attempt >= 4) throw error;
      }
    }
  }
  return drafts;
}

/**
 * Publish a kept draft whose post was seen, as its poster's request.
 *
 * The text is rebuilt from what was kept and must be the text the post
 * committed to, so the request shown is exactly what was posted. A request
 * prepared for one wallet is published only for that wallet's post: its
 * text names that wallet. A draft naming no poster becomes the request of
 * the wallet that posted it, at the time it did.
 */
export async function publishKeptDraft(
  draft: BoardDraft,
  seen: { poster: Address; postedAt: string; post: CheckedBoardPost },
  store: DraftStore,
): Promise<{ ok: true; created: boolean; brief: Brief } | Refusal> {
  const poster = getAddress(draft.poster ?? seen.poster);
  if (getAddress(seen.poster) !== poster) return { ok: false, status: 409, error: 'The post came from a wallet other than the one the request was prepared for.' };
  const signed = { poster, postedAt: draft.postedAt ?? seen.postedAt, boardRef: draft.ref };
  const text = boardRequestText({ ...draft.content, ...signed });
  if (text !== draft.text || keccak256(stringToBytes(text)).toLowerCase() !== draft.briefHash.toLowerCase()) {
    return { ok: false, status: 500, error: 'The kept draft no longer rebuilds the text its post committed to.' };
  }
  const published = await publishBoardRequest(draft.content, signed, seen.post, { store, targetProblem: async () => null });
  if (published.ok) store.markBoardDraftPosted(draft.id);
  return published;
}

export interface DraftStatusDeps {
  store?: DraftStore;
  find?: typeof findBoardRequestTransaction;
  read?: (hash: Hex) => Promise<BoardTransaction>;
  blockTime?: (blockNumber: bigint) => Promise<string>;
  announce?: (brief: Brief) => Promise<void>;
  now?: number;
}

/**
 * Where a draft stands, for the page that made it: posted, with its
 * request; waiting for its post; or no longer kept. Asked every few
 * seconds while the page is open, so a post shows within a moment rather
 * than at the next sweep. Null for a draft Pokter does not have.
 *
 * The board's recent events are searched for the draft's hash, and the
 * transaction found is checked as a record is: sent to the board, posting
 * exactly this hash, confirmed by the board's own event. The board took it
 * only from a wallet holding an Agent ID, so that is not asked again.
 */
export async function boardDraftStatus(
  id: string,
  board: Address,
  deps: DraftStatusDeps = {},
): Promise<{ status: 'posted'; requestId: string } | { status: 'waiting' } | { status: 'expired' } | null> {
  const store = deps.store ?? getBriefStore();
  const now = deps.now ?? Date.now();
  const draft = store.boardDraft(id);
  if (!draft) return null;
  if (draft.status === 'posted') return { status: 'posted', requestId: draft.requestId };
  if (!draftLive(draft, now)) return { status: 'expired' };

  const hash = await (deps.find ?? findBoardRequestTransaction)(board, { post: { poster: draft.poster ?? undefined, briefHash: draft.briefHash } });
  if (!hash) return { status: 'waiting' };
  const sent = await (deps.read ?? readBoardTransaction)(hash);
  const poster = getAddress(draft.poster ?? sent.from);
  const reading = readBoardRequestTx({
    request: { ...draft.content, poster, postedAt: draft.postedAt ?? iso(now), boardRef: draft.ref, board: null },
    board,
    tx: { from: sent.from, to: sent.to, input: sent.input },
    succeeded: sent.succeeded,
    logs: sent.logs,
  });
  if (!reading.ok || reading.action !== 'post') return { status: 'waiting' };

  const postedAt = draft.postedAt ?? (sent.blockNumber === undefined ? iso(now) : await (deps.blockTime ?? boardBlockTime)(sent.blockNumber).catch(() => iso(now)));
  const published = await publishKeptDraft(draft, { poster, postedAt, post: { requestId: reading.requestId, tx: hash, expiresAt: reading.expiresAt } }, store);
  if (!published.ok) throw new Error(published.error);
  if (published.created) await (deps.announce ?? announceRequest)(published.brief);
  return { status: 'posted', requestId: published.brief.id };
}

/**
 * Publish every kept draft posted among a run of the board's events: the
 * sweep's read of the board calls this with each chunk it stores, so a
 * request posted from a pasted prompt is on Pokter within about ten
 * minutes, whether or not anyone opened Pokter.
 *
 * Cheap when nothing matches: one indexed lookup of the run's hashes. A
 * hash posted twice is the request of its first post, in chain order; a
 * draft already published is not looked at again, so a rescanned chunk
 * publishes nothing twice. One draft failing does not stop the others.
 */
export async function publishBoardDraftPosts(
  events: readonly BoardEvent[],
  deps: { store?: DraftStore; announce?: (brief: Brief) => Promise<void>; now?: number } = {},
): Promise<{ published: string[] }> {
  const posts = events.filter((e): e is BoardEvent & { briefHash: Hex; requestId: string; wallet: string } => e.kind === 'request' && !!e.briefHash && !!e.requestId && !!e.wallet);
  if (posts.length === 0) return { published: [] };
  const store = deps.store ?? getBriefStore();
  const waiting = new Map(store.openBoardDraftsByHash(posts.map((e) => e.briefHash)).map((d) => [d.briefHash.toLowerCase(), d]));
  const published: string[] = [];
  for (const event of posts) {
    const draft = waiting.get(event.briefHash.toLowerCase());
    if (!draft) continue;
    const postedAt = event.time ?? iso(deps.now ?? Date.now());
    /* Posted after it stopped being kept, or by a wallet its text does not name: not this draft's post. */
    if (!draftLive(draft, Date.parse(postedAt))) continue;
    if (draft.poster && draft.poster.toLowerCase() !== event.wallet.toLowerCase()) continue;
    waiting.delete(event.briefHash.toLowerCase());
    try {
      const result = await publishKeptDraft(
        draft,
        { poster: getAddress(event.wallet), postedAt, post: { requestId: event.requestId, tx: event.tx, expiresAt: iso((event.expiresAt ?? 0) * 1000) } },
        store,
      );
      if (!result.ok) {
        console.error(`[board-drafts] draft ${draft.id} was posted in ${event.tx} but not published: ${result.error}`);
        continue;
      }
      published.push(result.brief.id);
      if (result.created) await (deps.announce ?? announceRequest)(result.brief);
    } catch (error) {
      console.error(`[board-drafts] draft ${draft.id} was posted in ${event.tx} but not published:`, error);
    }
  }
  return { published };
}

export type TryOutcome =
  /**
   * A request ready to post from this wallet: the same one as last time when
   * `reused`. `eligible` is every kind that could be written for it, read
   * when this one was; absent for a reused request, which read nothing.
   */
  | { kind: 'ready'; draft: BoardDraft; call: ReturnType<typeof boardDraftCall>; reused: boolean; eligible?: DraftCategory[] }
  /** The wallet already posted the one it was given. */
  | { kind: 'posted'; draft: BoardDraft }
  /** The wallet holds no Agent ID, so the board would refuse its post. */
  | { kind: 'no-agent-id' }
  /** The board or Pokter would not take it, in words to pass on. */
  | { kind: 'refused'; reason: string }
  /** Too many fresh requests for this wallet just now. */
  | { kind: 'limited' };

export interface TryDeps {
  store?: DraftStore;
  now?: number;
  pick?: Chooser;
  enabled?: HireTokenSet;
  /** The kinds this deployment writes (`enabledDraftCategories`). */
  categories?: readonly DraftCategory[];
  /** The kind the holder asked for (`&kind=`), written when it can be for them. */
  kind?: DraftCategory | null;
  /** Whether the wallet holds a Venus loan or PancakeSwap v3 liquidity: only then is a request about it written. A read that fails counts as no. */
  hasPosition?: (kind: PositionKind, wallet: Address) => Promise<boolean>;
  /**
   * What the wallet holds of each dollar token the escrow takes
   * (`readStableBalances`), so its request is priced in one it can pay
   * (`draftTokenFor`). A read that fails prices it in USDT as before.
   */
  stables?: (wallet: Address) => Promise<ReadonlyArray<{ token: PaymentToken; balance: bigint }>>;
  /** Asked only before a fresh request is prepared: false when this wallet has had too many lately. */
  allowFresh?: () => boolean;
  holds?: (wallet: Address) => Promise<boolean>;
  simulate?: NonNullable<Parameters<typeof prepareBoardRequest>[2]>['simulate'];
  /** Whether the wallet already posted the request it was given, and if so its publication: `recordBoardRequest`. */
  record?: typeof recordBoardRequest;
  announce?: (brief: Brief) => Promise<void>;
}

/**
 * A ready request for one wallet, for an assistant that fetched it with
 * that wallet's address (`/board/try.txt`).
 *
 * Built by the same path as a request a holder writes (`prepareBoardRequest`):
 * the wallet must hold an Agent ID and the board must accept the post from
 * it, judged by simulating that wallet's own call. Its text names the
 * wallet, as a signed request's does, and it is kept with the wallet so
 * the sweep can publish it once posted.
 *
 * Asked again within a day, the wallet gets the same request, so a second
 * fetch never puts a second hash in front of it; first, the board is asked
 * whether it was posted meanwhile, and if it was, it is published now and
 * said to be posted. `fresh` asks for a new one regardless.
 */
export async function boardTryFor(wallet: Address, board: Address, askedFresh: boolean, deps: TryDeps = {}): Promise<TryOutcome> {
  let fresh = askedFresh;
  const store = deps.store ?? getBriefStore();
  const now = deps.now ?? Date.now();
  const poster = getAddress(wallet);

  const latest = store.latestBoardDraftFor(poster, iso(now - DRAFT_LIFETIME_MS));
  /* Asking for a kind other than the one prepared is asking for a new request. */
  if (latest && deps.kind && latest.content.category !== deps.kind && latest.status !== 'posted') fresh = true;
  if (latest && !fresh) {
    if (latest.status === 'posted') return { kind: 'posted', draft: latest };
    if (latest.postedAt && now - Date.parse(latest.createdAt) < WALLET_REUSE_MS) {
      try {
        const recorded = await (deps.record ?? recordBoardRequest)({ poster, postedAt: latest.postedAt, content: latest.content }, board, { store, now });
        if (recorded.ok) {
          store.markBoardDraftPosted(latest.id);
          if (recorded.created) await (deps.announce ?? announceRequest)(recorded.brief);
          return { kind: 'posted', draft: { ...latest, status: 'posted' } };
        }
      } catch {
        /* The board could not be read just now: the request is still the one to post. */
      }
      return { kind: 'ready', draft: latest, call: boardDraftCall(latest, board), reused: true };
    }
  }

  if (deps.allowFresh && !deps.allowFresh()) return { kind: 'limited' };
  const token = draftPaymentToken(deps.enabled);
  if (!token) return { kind: 'refused', reason: 'USDT is not offered for hiring on BNB Chain here, so Pokter has no request to give.' };
  const pick = deps.pick ?? randomPick;
  const eligible = await eligibleCategories(poster, deps);
  const seen = lately(store, now);
  const category = chooseDraftCategory({ asked: deps.kind, eligible, recent: seen.categories, pick }) ?? 'token-safety';
  const offered = new Set(offeredTokens(BOARD_CHAIN_ID, deps.enabled).map((t) => t.address.toLowerCase()));
  const holdings = deps.stables ? ((await deps.stables(poster).catch(() => [])) ?? []).filter((h) => offered.has(h.token.address.toLowerCase())) : [];
  const payIn = draftTokenFor(token, holdings, DRAFT_ANSWERERS[category].priceU);
  const terms = composeCategoryTerms(category, payIn, { pick, wallet: poster, avoidTokens: seen.tokens });
  if (!terms) return { kind: 'refused', reason: 'Pokter could not write that kind of request for this wallet.' };
  let held: boolean | null = null;
  const prepared = await prepareBoardRequest({ poster, content: terms }, board, {
    holds: async (address) => (held = await (deps.holds ?? holdsAgentId)(address)),
    simulate: deps.simulate,
    targetProblem: async () => null,
    now,
  });
  if (!prepared.ok) return held === false ? { kind: 'no-agent-id' } : { kind: 'refused', reason: prepared.error };

  const read = parseBriefContent(prepared.record.content, now, deps.enabled);
  if (!read.ok) return { kind: 'refused', reason: read.error };
  const draft: BoardDraft = {
    id: crypto.randomUUID(),
    poster,
    ref: null,
    content: read.content,
    text: prepared.text,
    briefHash: prepared.briefHash,
    postedAt: prepared.record.postedAt,
    boardExpiry: Math.floor(Date.parse(prepared.expiresAt) / 1000),
    createdAt: iso(now),
    status: 'open',
    requestId: prepared.id,
  };
  store.addBoardDraft(draft, prunedBefore(now));
  return { kind: 'ready', draft, call: boardDraftCall(draft, board), reused: false, eligible };
}

/**
 * The kinds that can be written for this wallet: every enabled kind open to
 * anyone, and a position kind only when the wallet holds that position. A
 * position is read only when its kind is enabled, and a failed read counts
 * as none: a request about a loan Pokter could not see is not written.
 */
export async function eligibleCategories(wallet: Address, deps: Pick<TryDeps, 'categories' | 'hasPosition'>): Promise<DraftCategory[]> {
  const enabled = deps.categories ?? enabledDraftCategories(process.env.BOARD_DRAFT_CATEGORIES);
  const open = DRAFT_CATEGORIES.filter((c) => enabled.includes(c) && OPEN_DRAFT_CATEGORIES.includes(c));
  const owned: DraftCategory[] = [];
  if (deps.hasPosition) {
    const kinds = (Object.entries(POSITION_DRAFT_CATEGORIES) as Array<[DraftCategory, PositionKind]>).filter(([c]) => enabled.includes(c));
    const held = await Promise.all(kinds.map(([, kind]) => deps.hasPosition!(kind, wallet).catch(() => false)));
    kinds.forEach(([category], i) => {
      if (held[i]) owned.push(category);
    });
  }
  const all = [...open, ...owned];
  return all.length > 0 ? all : ['token-safety'];
}
