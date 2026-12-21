import { getAddress, isAddress } from 'viem';

import { freeChecksOn } from '@/lib/house/free-checks';
import { logAndPublic } from '@/lib/api/public-error';
import { boardTryFor, type TryOutcome } from '@/lib/board/drafts-server';
import { categoryAnswerer, enabledDraftCategories, isDraftCategory, OPEN_DRAFT_CATEGORIES } from '@/lib/board/drafts';
import { readStableBalances } from '@/lib/board/hire-funds-read';
import { hasMainnetPosition } from '@/lib/house/position-read';
import { boardContract } from '@/lib/board/server';
import { tryLimitedReply, tryNoAgentIdReply, tryPostedReply, tryReadyReply, tryRefusedReply, tryUsageReply } from '@/lib/board/try-reply';
import { siteUrl } from '@/lib/site';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * A ready PokterBoard request for one wallet, in plain text, for Binance AI
 * Pro to fetch from the one prompt everyone pastes (`aiProTryPrompt`):
 * `/board/try.txt?wallet=0x…`, and `&new=1` for a different request.
 *
 * Outside `/api/` on purpose: robots.txt keeps crawlers out of `/api/`, and
 * an assistant's fetcher that honours it would refuse the prompt's link.
 * The answer is not for search, so it carries `noindex` instead.
 *
 * Every answer meant for the holder is a 200, with what happened in
 * `x-pokter-status`: an assistant's fetch tool may show only "HTTP 409" for
 * an error, and the holder needs the sentence ("claim an Agent ID, then
 * ask again"), not the code. Too many requests and failures keep their
 * codes.
 *
 * Limits: per client, generous, because every holder in a group chat may
 * be fetching through the same assistant's servers; per wallet, a few
 * fetches a minute; and at most five fresh requests a wallet an hour, so
 * no wallet can be given an endless run of hashes. A fetch that finds the
 * request already prepared costs no chain read beyond checking whether it
 * was posted.
 */
function reply(body: string, status: string, code = 200, extra: Record<string, string> = {}): Response {
  return new Response(`${body}\n`, {
    status: code,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-pokter-status': status, ...extra },
  });
}

export async function GET(request: Request): Promise<Response> {
  const client = requestClientKey(request);
  const rate = consumeRateLimit(`board-try:${client}`, { limit: 120, windowMs: 10 * 60_000 });
  if (!rate.allowed) return reply('Too many requests from here. Try again in a minute. Nothing was posted.', 'limited', 429, { 'retry-after': String(rate.retryAfterSeconds) });

  const origin = siteUrl();
  const url = new URL(request.url);
  const given = url.searchParams.get('wallet')?.trim() || null;
  if (!given || !isAddress(given, { strict: false })) return reply(tryUsageReply(origin, given), 'usage');
  const wallet = getAddress(given);
  const fresh = ['1', 'true', 'yes'].includes((url.searchParams.get('new') ?? '').toLowerCase());
  const askedKind = url.searchParams.get('kind')?.trim().toLowerCase() ?? null;
  const kind = isDraftCategory(askedKind) ? askedKind : null;
  const categories = enabledDraftCategories(process.env.BOARD_DRAFT_CATEGORIES);

  const perWallet = consumeRateLimit(`board-try-wallet:${wallet.toLowerCase()}`, { limit: 10, windowMs: 60_000 });
  if (!perWallet.allowed) return reply('Too many requests for this wallet. Try again in a minute. Nothing was posted.', 'limited', 429, { 'retry-after': String(perWallet.retryAfterSeconds) });

  const board = boardContract();
  if (!board) return reply('PokterBoard is not open on this deployment, so there is nothing to post. Nothing was posted.', 'closed');

  let outcome: TryOutcome;
  try {
    outcome = await boardTryFor(wallet, board.address, fresh, {
      allowFresh: () => consumeRateLimit(`board-try-fresh:${wallet.toLowerCase()}`, { limit: 5, windowMs: 3_600_000 }).allowed,
      categories,
      kind,
      hasPosition: hasMainnetPosition,
      stables: readStableBalances,
    });
  } catch (error) {
    return reply(`Pokter could not prepare a request just now: ${logAndPublic('board/try', error)} Try again in a minute. Nothing was posted.`, 'error', 502);
  }

  /*
   * The kinds this wallet could be given instead, offered as links: those
   * found when its request was written, or for a request prepared earlier,
   * the kinds open to anyone (its position is not read again just to list them).
   */
  const others = (current: string | null | undefined, eligible?: readonly string[]) =>
    categories.filter((c) => c !== current && (eligible ? eligible.includes(c) : OPEN_DRAFT_CATEGORIES.includes(c)));
  switch (outcome.kind) {
    case 'ready':
      return reply(
        tryReadyReply({
          origin,
          draft: outcome.draft,
          call: outcome.call,
          answerer: categoryAnswerer(outcome.draft.content, freeChecksOn(process.env.HOUSE_FREE_CHECKS)),
          otherKinds: others(outcome.draft.content.category, outcome.eligible),
        }),
        outcome.reused ? 'ready-again' : 'ready',
      );
    case 'posted':
      return reply(tryPostedReply({ origin, draft: outcome.draft, otherKinds: others(outcome.draft.content.category) }), 'posted');
    case 'no-agent-id':
      return reply(tryNoAgentIdReply(origin, wallet), 'no-agent-id');
    case 'refused':
      return reply(tryRefusedReply(wallet, outcome.reason), 'refused');
    case 'limited':
      return reply(tryLimitedReply(wallet), 'limited');
  }
}
