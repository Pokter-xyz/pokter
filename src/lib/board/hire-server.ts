import 'server-only';

import { getAddress, parseUnits, type Address } from 'viem';

import type { CardRating } from '@/lib/board/card-rating';
import { hireForChosenProposal } from '@/lib/briefs/hired';
import { hireTaskFromRequest, requestAmountLabel, type Bid, type Brief } from '@/lib/briefs/model';
import { orderProposals } from '@/lib/briefs/proposal-order';
import { getBriefStore } from '@/lib/briefs/store';
import { getJobStore } from '@/lib/erc8183/store';
import type { AgenticAnswer } from '@/lib/hire/agentic-server';
import { AGENTIC_CHAIN_ID, type AgenticNext } from '@/lib/hire/agentic';
import { agentNote, displayName } from '@/lib/assistant/mandate';
import { requestToken } from '@/lib/network/tokens';
import { fundsVerdict, type FundsHeld, type FundsVerdict } from './hire-funds';
import { hireEvidenceLine, type AgentEvidence } from './hire-evidence';
import { hireRatingLine, type HireChoice, type HireQuestion, type HiredChoice } from './hire-reply';

/**
 * Hiring a proposal on a PokterBoard request from Binance AI Pro, one
 * fetch of `/board/hire.txt` at a time.
 *
 * AI Pro reads a page and previews a call; it keeps nothing between
 * fetches, and the wallet it drives signs only typed data. So the hire is
 * the agentic one (`lib/hire/agentic.ts`): prepared once with the
 * proposal's terms, then each fetch reads the chain and hands out the next
 * of the five calls. What AI Pro cannot carry, the prepared hire's key and
 * where on the escrow to find the job it created, is kept per wallet and
 * proposal (`board_hires`).
 *
 * Funding is the choice. Choosing a proposal is otherwise a signature that
 * moves no money (`/api/briefs/{id}/award`), and the award is all Pokter
 * keeps of it. Here the poster's own wallet funds a job for that agent, at
 * no more than that price, with that request's task, and that is a firmer
 * statement of the same choice than a signature. So a hire may start from
 * any proposal on the poster's open request, and the request is marked
 * chosen only once the chain shows the job funded from the poster's
 * wallet. Nothing a fetch says changes a request before that: anyone can
 * fetch the page with any wallet, so a fetch alone proves nothing.
 *
 * A request already chosen another way can be hired only from the
 * proposal chosen on it.
 */

/**
 * The price the agent signed, in the token's smallest unit.
 *
 * `priceRaw` is what the bidder signed and is exact. `priceU` is the same
 * number as a float for display, so it is only the fallback, for proposals
 * stored before the raw price was kept.
 */
function signedPrice(bid: Pick<Bid, 'priceRaw' | 'priceU'>, decimals: number): bigint {
  if (/^\d+$/.test(bid.priceRaw ?? '')) return BigInt(bid.priceRaw);
  return parseUnits(String(bid.priceU), decimals);
}

/** How long after the create call was handed out an empty search is read as "not landed yet" rather than "not sent". */
export const CREATE_WAIT_MS = 90_000;

export interface HireDeps {
  store?: ReturnType<typeof getBriefStore>;
  jobsOf?: (wallet: Address) => ReturnType<ReturnType<typeof getJobStore>['byClient']>;
  /** Each proposal's agent, its name and its PokterBoard rating, as the request page's cards read them. */
  cards: (bids: Bid[]) => Promise<Array<{ bid: Bid; name: string; board: CardRating | null; evidence?: AgentEvidence | null }>>;
  /**
   * Prepare the hire through `prepare_hire`'s route; its key, or the
   * refusal in its words. A refusal that names the fields the agent
   * declares carries them, so the holder can be asked rather than told to
   * find them.
   */
  prepare: (body: Record<string, unknown>) => Promise<{ ok: true; requestKey: string } | { ok: false; reason: string; questions?: HireQuestion[] }>;
  /** The next call, read from the chain (`agenticNextFor`). */
  next: (input: { requestKey: string; wallet: Address; searchFrom: string | null; deliverDays: number }) => Promise<AgenticAnswer>;
  /** What the wallet holds of the proposal's token and of BNB, and what gas costs now. */
  funds?: (wallet: Address, token: Address) => Promise<FundsHeld>;
  now?: number;
}

export type HireListOutcome =
  | { kind: 'no-requests' }
  | { kind: 'no-proposals'; requests: Array<{ id: string; title: string }>; hired: HiredChoice[] }
  | { kind: 'choices'; choices: HireChoice[]; hired: HiredChoice[] };

export type HireStepOutcome =
  | { kind: 'refused'; reason: string }
  | { kind: 'call'; choice: HireChoice; next: Extract<AgenticNext, { state: 'call' }> }
  | { kind: 'waiting'; choice: HireChoice; givenAt: string }
  | { kind: 'funded'; choice: HireChoice; jobId: string }
  | { kind: 'short'; choice: HireChoice; verdict: Extract<FundsVerdict, { ok: false }> }
  | { kind: 'needs-inputs'; choice: HireChoice; reason: string; questions: HireQuestion[] }
  | { kind: 'stopped'; choice: HireChoice; reason: string; lapsed: boolean };

/* Requests a wallet posted on PokterBoard, on the chain an Agentic Wallet hires on, and not withdrawn. */
function boardRequestsOf(store: NonNullable<HireDeps['store']>, wallet: Address): Brief[] {
  return store.byPoster(wallet).filter((r) => r.board && r.chainId === AGENTIC_CHAIN_ID && r.state !== 'cancelled');
}

/* The proposals that can still be hired on a request: the chosen one, or, while it is open, any. */
function hireable(request: Brief, bids: readonly Bid[]): Bid[] {
  if (request.state === 'awarded') return bids.filter((b) => b.id === request.awardedBidId);
  return request.state === 'open' ? [...bids] : [];
}

function choiceOf(request: Brief, bid: Bid, card: { name: string; board: CardRating | null; evidence?: AgentEvidence | null } | undefined): HireChoice {
  return {
    bidId: bid.id,
    requestId: request.id,
    requestTitle: request.title,
    agentName: displayName(card?.name, `Agent #${bid.agentTokenId}`),
    agentPath: `/agents/${bid.agentChainId}/${bid.agentTokenId}`,
    price: requestAmountLabel({ chainId: request.chainId, paymentToken: bid.paymentToken ?? request.paymentToken }, bid.priceU),
    deliverDays: bid.deliverDays,
    note: agentNote(bid.note, 240),
    rating: card?.board ? hireRatingLine(card.board) : 'PokterBoard cannot rate this agent.',
    evidence: hireEvidenceLine(card?.evidence ?? null),
  };
}

/** The proposals a wallet can hire on its PokterBoard requests, and the ones it already hired. */
export async function boardHireChoices(wallet: Address, deps: HireDeps): Promise<HireListOutcome> {
  const store = deps.store ?? getBriefStore();
  const jobs = (deps.jobsOf ?? ((w) => getJobStore().byClient(w)))(wallet);
  const requests = boardRequestsOf(store, wallet);
  if (requests.length === 0) return { kind: 'no-requests' };

  const open: Array<{ request: Brief; bid: Bid }> = [];
  const hired: Array<{ request: Brief; bid: Bid; jobId: string }> = [];
  const waiting: Array<{ id: string; title: string }> = [];
  for (const request of requests) {
    const bids = store.bidsFor(request.id);
    const funded = bids
      .map((bid) => ({ bid, hire: hireForChosenProposal(jobs, request, bid) }))
      .find(({ hire }) => hire && !hire.returned);
    if (funded?.hire) {
      hired.push({ request, bid: funded.bid, jobId: funded.hire.jobId });
      continue;
    }
    const can = hireable(request, bids);
    if (can.length === 0 && request.state === 'open') waiting.push({ id: request.id, title: request.title });
    for (const bid of can) open.push({ request, bid });
  }

  const cards = new Map((await deps.cards([...open, ...hired].map((x) => x.bid))).map((c) => [c.bid.id, c]));
  const hiredChoices = hired.map(({ request, bid, jobId }) => ({ requestId: request.id, requestTitle: request.title, agentName: choiceOf(request, bid, cards.get(bid.id)).agentName, jobId }));
  if (open.length === 0) return { kind: 'no-proposals', requests: waiting, hired: hiredChoices };
  /* Request by request, in the order its page shows them: an assistant reads the list from the top, so the first line must not be the cheapest agent that seldom replies. */
  const choices = [...new Set(open.map(({ request }) => request))].flatMap((request) =>
    orderProposals(
      open.filter((x) => x.request === request),
      ({ bid }) => ({ bid, verdict: cards.get(bid.id)?.evidence?.verdict ?? null, outsideCompleted: cards.get(bid.id)?.evidence?.outsideCompleted ?? 0 }),
      request.awardedBidId,
    ),
  );
  return { kind: 'choices', choices: choices.map(({ request, bid }) => choiceOf(request, bid, cards.get(bid.id))), hired: hiredChoices };
}

/**
 * The next step of hiring one proposal from this wallet: prepared the first
 * time, then whatever the chain says comes next. `again` forgets the job a
 * create call made, for a hire whose signed price lapsed before funding.
 */
export async function boardHireStep(wallet: Address, bidId: string, options: { again?: boolean; answers?: Record<string, string> }, deps: HireDeps): Promise<HireStepOutcome> {
  const store = deps.store ?? getBriefStore();
  const now = deps.now ?? Date.now();
  const bid = /^[0-9a-f-]{36}$/i.test(bidId) ? store.bid(bidId) : null;
  const request = bid ? store.get(bid.briefId) : null;
  if (!bid || !request) return { kind: 'refused', reason: 'No proposal on Pokter has that id. Open the link without &proposal= for the proposals on your requests.' };
  if (getAddress(request.poster) !== wallet) return { kind: 'refused', reason: `That proposal answers a request posted by another wallet, and only its poster can hire from it. ${wallet} did not post it.` };
  if (request.chainId !== AGENTIC_CHAIN_ID) return { kind: 'refused', reason: `That request is to be paid on chain ${request.chainId}, and an Agentic Wallet hires on BNB Chain mainnet (56).` };
  if (request.state === 'cancelled') return { kind: 'refused', reason: 'That request was withdrawn, so nothing on it can be hired.' };
  if (request.state === 'awarded' && request.awardedBidId !== bid.id) {
    return { kind: 'refused', reason: 'Another proposal was chosen on that request, so this one cannot be hired. Open the link without &proposal= for the one chosen.' };
  }
  const token = requestToken(request.chainId, bid.paymentToken ?? request.paymentToken);
  if (!token) return { kind: 'refused', reason: 'That proposal is priced in a token Pokter cannot name, so it cannot be hired here.' };

  const [card] = await deps.cards([bid]);
  const choice = choiceOf(request, bid, card);
  const funded = (jobId: string): HireStepOutcome => {
    /* The chain shows this wallet funded the proposal: that is the poster's choice, recorded now. */
    if (request.state === 'open') store.award(request.id, bid.id);
    store.setBoardHireJob(wallet, bid.id, jobId, new Date(now).toISOString());
    return { kind: 'funded', choice, jobId };
  };

  const already = hireForChosenProposal((deps.jobsOf ?? ((w) => getJobStore().byClient(w)))(wallet), request, bid);
  if (already && !already.returned) return funded(already.jobId);

  /*
   * Before the first call, and before each later one, because every call
   * before funding succeeds on a balance of zero. See `hire-funds.ts`:
   * stopping here costs the holder one fetch, and not stopping costs them
   * four confirmed transactions and a job nobody can fund.
   *
   * A read that fails is not a shortfall. The holder keeps the hire they
   * would have had before this check existed, which is the behaviour this
   * only ever improves on.
   */
  let row = store.boardHire(wallet, bid.id);
  if (row?.jobId) return funded(row.jobId);
  if (deps.funds) {
    const held = await deps.funds(wallet, token.address).catch(() => null);
    if (held) {
      const verdict = fundsVerdict(held, { price: signedPrice(bid, token.decimals), decimals: token.decimals, symbol: token.symbol });
      if (!verdict.ok) return { kind: 'short', choice, verdict };
    }
  }
  if (!row) {
    const prepared = await deps.prepare({
      chainId: bid.agentChainId,
      tokenId: bid.agentTokenId,
      task: hireTaskFromRequest(request),
      escrowChainId: AGENTIC_CHAIN_ID,
      maxBudget: bid.priceU,
      owner: wallet,
      paymentToken: token.address,
      /* A proposal chosen by signature is hired as that choice, so the prepared hire names it. */
      ...(request.awardedBidId === bid.id ? { proposalId: bid.id } : {}),
      /* The holder's answers to the agent's own declared inputs, bound to the keys they were asked for. */
      ...(options.answers && Object.keys(options.answers).length > 0 ? { answers: options.answers } : {}),
    });
    if (!prepared.ok) {
      /* A refusal that names fields is a question, not a dead end: it is answerable and the hire resumes. */
      if (prepared.questions && prepared.questions.length > 0) return { kind: 'needs-inputs', choice, reason: prepared.reason, questions: prepared.questions };
      return { kind: 'refused', reason: prepared.reason };
    }
    store.startBoardHire(wallet, bid.id, prepared.requestKey, new Date(now).toISOString());
    row = store.boardHire(wallet, bid.id)!;
  }
  if (options.again) {
    store.setBoardHireCreate(wallet, bid.id, null, null);
    row = { ...row, searchFrom: null, createGivenAt: null };
  }

  const answer = await deps.next({ requestKey: row.requestKey, wallet, searchFrom: row.searchFrom, deliverDays: bid.deliverDays });
  if (!answer.ok) return { kind: 'refused', reason: answer.error };
  const { next } = answer;
  if (next.state === 'funded') return funded(next.jobId);
  if (next.state === 'stopped') return { kind: 'stopped', choice, reason: next.reason, lapsed: next.lapsed === true };
  if (next.step === 'create') {
    /* Asked again before the job it was given to create is on chain: say so, rather than hand out a second job. */
    if (row.createGivenAt && now - Date.parse(row.createGivenAt) < CREATE_WAIT_MS) return { kind: 'waiting', choice, givenAt: row.createGivenAt };
    store.setBoardHireCreate(wallet, bid.id, next.searchFrom ?? null, new Date(now).toISOString());
  }
  return { kind: 'call', choice, next };
}
