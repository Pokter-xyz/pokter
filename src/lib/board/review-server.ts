import 'server-only';

import { createPublicClient, getAddress, type Address, type Hex } from 'viem';
import { bsc } from 'viem/chains';

import { readTransport } from '@/lib/chain/rpc';
import { publicReadUrls } from '@/lib/chain/transport';
import { jobAmountLabel } from '@/lib/erc8183/job-amount';
import { getJobStore } from '@/lib/erc8183/store';
import type { HiredJob } from '@/lib/erc8183/types';
import { jobAgentIdentity } from '@/lib/reviews/job-identity';
import { reviewableJob, validReviewContent, type ReviewContent, type VerifiedReview } from '@/lib/reviews/model';
import { getReviewStore } from '@/lib/reviews/store';
import type { BoardEvent } from './activity';
import { prepareBoardReview, verifyBoardReview, type ReviewedJob } from './agent-review';
import { BOARD_CHAIN_ID, commentHash, reviewedProvider } from './contract';
import { refreshBoardRatings } from './ratings';
import { boardContract, holdsAgentId, simulateBoardReview } from './server';

/**
 * Reviewing a paid agent on PokterBoard from Binance AI Pro
 * (`/board/review.txt`), and showing the review's comment once it is on
 * chain.
 *
 * The board records the stars, three answers and a hash of the comment.
 * Its text reaches Pokter from whoever wrote the review, and is shown only
 * because it hashes to what the buyer's wallet recorded. A wallet driven
 * by its owner's assistant hands the text over after sending
 * (`/api/reviews/board/record`). AI Pro does not come back, so the text is
 * kept when the call is prepared (`board_review_texts`), and the sweep's
 * scan of the board's events shows it once the review lands
 * (`publishBoardReviewTexts`), checked by the same code as the record
 * route (`recordBoardReview`).
 */

/** A job as the escrow reports it, with what a review is checked against. */
type ChainJob = ReviewedJob & { description: string };

/*
 * Read through the escrow SDK, loaded only when a job is read: the board
 * scan imports this module, and its tests run where the SDK cannot load.
 */
async function readMainnetJob(jobId: string, chainId: number = BOARD_CHAIN_ID): Promise<ChainJob> {
  const [{ altanaNetworkFor }, { getErc8183Job }] = await Promise.all([import('@/lib/altana/client'), import('@/lib/erc8183/job-read')]);
  return getErc8183Job(altanaNetworkFor(chainId), BigInt(jobId));
}

/** Check a sent board review against the job and these answers, and show it when they agree. */
export async function recordBoardReview(input: { chainId: number; jobId: string; content: ReviewContent; hash: Hex; board: Address }): Promise<{ ok: true; review: VerifiedReview | null } | { ok: false; status: number; error: string }> {
  const client = createPublicClient({ chain: bsc, transport: readTransport(BOARD_CHAIN_ID, publicReadUrls(BOARD_CHAIN_ID, process.env.BSC_MAINNET_RPC_URL)) });
  const [tx, receipt, job] = await Promise.all([
    client.getTransaction({ hash: input.hash }),
    client.getTransactionReceipt({ hash: input.hash }),
    readMainnetJob(input.jobId, input.chainId),
  ]);
  const verdict = verifyBoardReview({
    chainId: input.chainId,
    jobId: input.jobId,
    content: input.content,
    board: input.board,
    job,
    identity: jobAgentIdentity(input.chainId, input.jobId, job.description),
    tx: { from: tx.from, to: tx.to, input: tx.input, succeeded: receipt.status === 'success' },
  });
  if (!verdict.ok) return verdict;
  const store = getReviewStore();
  store.saveBoardReview({ ...verdict.review, boardTx: input.hash });
  const provider = reviewedProvider(receipt.logs, input.board);
  if (provider) await refreshBoardRatings({ wallets: [provider] }).catch(() => null);
  return { ok: true, review: store.get(input.chainId, input.jobId) };
}

/**
 * Show each review in these board events whose text Pokter kept for it.
 * Run from the board scan; a review that will not check out is logged and
 * passed over, never holding the scan back.
 */
export async function publishBoardReviewTexts(
  events: readonly BoardEvent[],
  deps: { record?: typeof recordBoardReview; board?: Address | null } = {},
): Promise<{ published: string[] }> {
  const board = deps.board === undefined ? (boardContract()?.address ?? null) : deps.board;
  if (!board) return { published: [] };
  const store = getReviewStore();
  const record = deps.record ?? recordBoardReview;
  const published: string[] = [];
  for (const event of events) {
    if (event.kind !== 'review' || !event.jobId || !event.commentHash) continue;
    const kept = store.boardReviewText(BOARD_CHAIN_ID, event.jobId, event.commentHash);
    if (!kept || kept.wallet !== event.wallet) continue;
    const existing = store.get(BOARD_CHAIN_ID, event.jobId);
    if (existing?.proof === 'board' && existing.boardTx) {
      store.deleteBoardReviewTexts(BOARD_CHAIN_ID, event.jobId);
      continue;
    }
    try {
      const result = await record({ chainId: BOARD_CHAIN_ID, jobId: event.jobId, content: kept.content, hash: event.tx, board });
      if (result.ok) {
        store.deleteBoardReviewTexts(BOARD_CHAIN_ID, event.jobId);
        published.push(event.jobId);
      } else {
        console.warn(`[board/review-texts] job ${event.jobId}: ${result.error}`);
      }
    } catch (error) {
      console.warn(`[board/review-texts] job ${event.jobId}: ${(error as Error).message}`);
    }
  }
  return { published };
}

/** A job of the wallet's, as the review list says it. */
export interface ReviewJobLine {
  jobId: string;
  agentName: string;
  agentPath: string | null;
  amount: string;
}

export type ReviewListOutcome =
  | { kind: 'no-agent-id' }
  | { kind: 'none' }
  | {
      kind: 'jobs';
      reviewable: ReviewJobLine[];
      /** Delivered, and waiting for the escrow's review window to end and the job to settle. */
      settling: Array<ReviewJobLine & { opensAt: string | null }>;
      /** Funded, not delivered yet. */
      working: ReviewJobLine[];
      reviewed: ReviewJobLine[];
    };

export interface ReviewDeps {
  jobsOf?: (wallet: Address) => HiredJob[];
  readJob?: (jobId: string) => Promise<ChainJob>;
  holdsAgentId?: (wallet: Address) => Promise<boolean>;
  /** Jobs already reviewed on the board, from its scanned events. */
  reviewedJobs?: () => Set<string>;
  simulate?: (review: VerifiedReview) => Promise<{ ok: true } | { ok: false; reason: string }>;
  board?: Address;
  /** The escrow's review window, in seconds, when known. */
  reviewWindowSeconds?: number | null;
  now?: number;
}

function lineOf(job: HiredJob): ReviewJobLine {
  return {
    jobId: job.jobId,
    agentName: job.agentName || `Agent #${job.agentTokenId}`,
    agentPath: job.agentTokenId ? `/agents/${job.agentChainId ?? 56}/${job.agentTokenId}` : null,
    amount: jobAmountLabel(job),
  };
}

/** The wallet's mainnet jobs hired through Pokter, newest first, as far as a review needs them. */
const MAX_JOBS = 12;

export async function boardReviewChoices(wallet: Address, deps: ReviewDeps = {}): Promise<ReviewListOutcome> {
  if (!(await (deps.holdsAgentId ?? holdsAgentId)(wallet))) return { kind: 'no-agent-id' };
  const jobs = (deps.jobsOf ?? ((w) => getJobStore().byClient(w)))(wallet)
    .filter((job) => job.chainId === BOARD_CHAIN_ID && job.origin !== 'elsewhere' && job.client && getAddress(job.client) === wallet)
    .sort((a, b) => Date.parse(b.hiredAt) - Date.parse(a.hiredAt))
    .slice(0, MAX_JOBS);
  if (jobs.length === 0) return { kind: 'none' };
  const reviewed = (deps.reviewedJobs ?? (() => reviewedOnBoard()))();
  const read = deps.readJob ?? ((id: string) => readMainnetJob(id));
  const out: Extract<ReviewListOutcome, { kind: 'jobs' }> = { kind: 'jobs', reviewable: [], settling: [], working: [], reviewed: [] };
  for (const job of jobs) {
    const line = lineOf(job);
    if (reviewed.has(job.jobId)) {
      out.reviewed.push(line);
      continue;
    }
    const chain = await read(job.jobId).catch(() => null);
    if (!chain || getAddress(chain.client) !== wallet) continue;
    if (reviewableJob(chain.statusName, chain.submittedAt)) out.reviewable.push(line);
    else if (chain.statusName === 'SUBMITTED') {
      const window = deps.reviewWindowSeconds ?? null;
      out.settling.push({ ...line, opensAt: window === null ? null : new Date((Number(chain.submittedAt) + window) * 1000).toISOString() });
    } else if (chain.statusName === 'FUNDED') out.working.push(line);
  }
  return out;
}

function reviewedOnBoard(): Set<string> {
  const board = boardContract();
  if (!board) return new Set();
  return new Set(getReviewStore().boardEvents(board.address).filter((e) => e.kind === 'review' && e.jobId).map((e) => e.jobId!));
}

/** The answers as AI Pro sends them in the link, before they are read. */
export interface RawReviewAnswers {
  stars: string | null;
  promised: string | null;
  speed: string | null;
  again: string | null;
  comment: string | null;
}

const YES = new Set(['yes', 'y', 'true', '1']);
const NO = new Set(['no', 'n', 'false', '0']);
const SPEEDS: Record<string, ReviewContent['speed']> = { early: 'early', 'on-time': 'on-time', ontime: 'on-time', 'on time': 'on-time', on_time: 'on-time', late: 'late' };

/** The holder's answers read from the link, or what is missing or not understood, in words. */
export function readReviewAnswers(raw: RawReviewAnswers): { ok: true; content: ReviewContent } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const word = (value: string | null) => (value ?? '').trim().toLowerCase();
  const stars = Number(word(raw.stars));
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) problems.push('stars must be a whole number from 1 to 5');
  const yesNo = (value: string | null, name: string): boolean | null => {
    const w = word(value);
    if (YES.has(w)) return true;
    if (NO.has(w)) return false;
    problems.push(`${name} must be yes or no`);
    return null;
  };
  const promised = yesNo(raw.promised, 'promised');
  const speed = SPEEDS[word(raw.speed)] ?? null;
  if (!speed) problems.push('speed must be early, on-time or late');
  const again = yesNo(raw.again, 'again');
  const comment = (raw.comment ?? '').replace(/\r\n?/g, '\n').trim();
  if (comment.length > 500) problems.push(`the comment is ${comment.length} characters, and may be at most 500`);
  if (problems.length > 0 || promised === null || again === null || !speed) return { ok: false, problems };
  const content: ReviewContent = { rating: stars, deliveredAsPromised: promised, speed, wouldHireAgain: again, comment };
  return validReviewContent(content) ? { ok: true, content } : { ok: false, problems: ['the answers could not be read as a review'] };
}

export type ReviewStepOutcome =
  | { kind: 'refused'; reason: string }
  | { kind: 'ready'; jobId: string; agentName: string; agentPath: string | null; content: ReviewContent; call: { to: Address; data: Hex }; expect: string };

/**
 * The board call for this review of this job from this wallet, once the
 * board would take it (simulated from the wallet), with its text kept to
 * show once the review is on chain.
 */
export async function boardReviewStep(wallet: Address, jobId: string, content: ReviewContent, deps: ReviewDeps = {}): Promise<ReviewStepOutcome> {
  const board = deps.board ?? boardContract()?.address;
  if (!board) return { kind: 'refused', reason: 'PokterBoard is not open on this deployment, so there is nowhere to record a review.' };
  const job = await (deps.readJob ?? ((id: string) => readMainnetJob(id)))(jobId);
  const identity = jobAgentIdentity(BOARD_CHAIN_ID, jobId, job.description);
  const result = await prepareBoardReview({
    chainId: BOARD_CHAIN_ID,
    jobId,
    wallet,
    content,
    board,
    job,
    identity,
    holdsAgentId: deps.holdsAgentId ?? ((address) => holdsAgentId(address)),
    simulate: deps.simulate ?? ((review) => simulateBoardReview(review, board)),
  });
  if (!result.ok) return { kind: 'refused', reason: result.error };
  getReviewStore().saveBoardReviewText({
    chainId: BOARD_CHAIN_ID,
    jobId,
    commentHash: commentHash(content.comment),
    wallet,
    content: { ...content, comment: content.comment.trim() },
    createdAt: new Date(deps.now ?? Date.now()).toISOString(),
  });
  const indexed = (deps.jobsOf ?? ((w) => getJobStore().byClient(w)))(wallet).find((j) => j.chainId === BOARD_CHAIN_ID && j.jobId === jobId);
  return {
    kind: 'ready',
    jobId,
    agentName: indexed?.agentName || (identity ? `Agent #${identity.tokenId}` : 'the agent'),
    agentPath: identity ? `/agents/${identity.chainId}/${identity.tokenId}` : null,
    content,
    call: { to: result.call.to, data: result.call.data },
    expect: result.expect,
  };
}
