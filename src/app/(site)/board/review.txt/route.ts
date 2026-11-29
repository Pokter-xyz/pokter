import { getAddress, isAddress } from 'viem';

import { logAndPublic } from '@/lib/api/public-error';
import { boardReviewChoices, boardReviewStep, readReviewAnswers } from '@/lib/board/review-server';
import {
  reviewChoicesReply,
  reviewInvalidReply,
  reviewNoAgentIdReply,
  reviewNoJobsReply,
  reviewReadyReply,
  reviewRefusedReply,
  reviewUsageReply,
} from '@/lib/board/review-reply';
import { boardContract } from '@/lib/board/server';
import { disputeWindowSeconds } from '@/lib/erc8183/dispute-window';
import { siteUrl } from '@/lib/site';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * Review a paid agent on PokterBoard from Binance AI Pro, in plain text
 * (`aiProReviewPrompt`): `/board/review.txt?wallet=0x…` lists the wallet's
 * jobs that can be reviewed and the questions to ask; with `job` and the
 * answers (`stars`, `promised`, `speed`, `again`, `comment`) it answers
 * with the board call, once the board would take it from that wallet
 * (`lib/board/review-server.ts`). The comment is kept and shown once the
 * review is on chain and its hash matches.
 *
 * Unsigned, and recording nothing on its own: anyone can open the link,
 * and a review exists only once the job's own wallet sends the call.
 * As `/board/try.txt`: outside `/api/`, `noindex`, and every answer meant
 * for the holder is a 200 with its outcome in `x-pokter-status`.
 */
function reply(body: string, status: string, code = 200, extra: Record<string, string> = {}): Response {
  return new Response(`${body}\n`, {
    status: code,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-pokter-status': status, ...extra },
  });
}

export async function GET(request: Request): Promise<Response> {
  const rate = consumeRateLimit(`board-review:${requestClientKey(request)}`, { limit: 120, windowMs: 10 * 60_000 });
  if (!rate.allowed) return reply('Too many requests from here. Try again in a minute. Nothing was sent.', 'limited', 429, { 'retry-after': String(rate.retryAfterSeconds) });

  const origin = siteUrl();
  const url = new URL(request.url);
  const given = url.searchParams.get('wallet')?.trim() || null;
  if (!given || !isAddress(given, { strict: false })) return reply(reviewUsageReply(origin, given), 'usage');
  const wallet = getAddress(given);
  const perWallet = consumeRateLimit(`board-review-wallet:${wallet.toLowerCase()}`, { limit: 10, windowMs: 60_000 });
  if (!perWallet.allowed) return reply('Too many requests for this wallet. Try again in a minute. Nothing was sent.', 'limited', 429, { 'retry-after': String(perWallet.retryAfterSeconds) });

  const board = boardContract();
  if (!board) return reply('PokterBoard is not open on this deployment, so there is nowhere to record a review. Nothing was sent.', 'closed');

  const jobId = url.searchParams.get('job')?.trim() || null;
  try {
    if (!jobId) {
      const outcome = await boardReviewChoices(wallet, { reviewWindowSeconds: await disputeWindowSeconds(56).catch(() => null) });
      if (outcome.kind === 'no-agent-id') return reply(reviewNoAgentIdReply(wallet), 'no-agent-id');
      if (outcome.kind === 'none') return reply(reviewNoJobsReply(origin, wallet), 'no-jobs');
      return reply(reviewChoicesReply({ origin, wallet, ...outcome }), outcome.reviewable.length > 0 ? 'reviewable' : 'not-yet');
    }
    if (!/^\d{1,18}$/.test(jobId)) return reply(reviewRefusedReply(`"${jobId.slice(0, 40)}" is not a job number.`), 'refused');
    const answers = readReviewAnswers({
      stars: url.searchParams.get('stars'),
      promised: url.searchParams.get('promised'),
      speed: url.searchParams.get('speed'),
      again: url.searchParams.get('again'),
      comment: url.searchParams.get('comment'),
    });
    if (!answers.ok) return reply(reviewInvalidReply(origin, wallet, jobId, answers.problems), 'invalid');
    const outcome = await boardReviewStep(wallet, jobId, answers.content, { board: board.address });
    if (outcome.kind === 'refused') return reply(reviewRefusedReply(outcome.reason), 'refused');
    return reply(reviewReadyReply({ origin, wallet, ...outcome }), 'ready');
  } catch (error) {
    return reply(`Pokter could not prepare the review just now: ${logAndPublic('board/review', error)} Try again in a minute. Nothing was sent.`, 'error', 502);
  }
}
