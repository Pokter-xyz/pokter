import { NextResponse } from 'next/server';

import { freeChecksOn } from '@/lib/house/free-checks';
import { originOf } from '@/lib/api/origin';
import { logAndPublic } from '@/lib/api/public-error';
import { aiProPostMessage } from '@/lib/board/ai-pro-message';
import { boardDraftCall, draftAnswerer, DRAFT_LIFETIME_MS, type BoardDraft } from '@/lib/board/drafts';
import { createBoardDrafts, TOUCHSTONE_PRICE_U } from '@/lib/board/drafts-server';
import { boardContract } from '@/lib/board/server';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';

export const dynamic = 'force-dynamic';

/** At most this many drafts in one call (`?count=`). */
const MAX_COUNT = 10;

/**
 * A request Pokter wrote for PokterBoard, ready to post from Binance AI Pro
 * with nothing to fill in (`lib/board/drafts.ts`): a token-safety check of
 * one well-known BNB Chain token, with a real budget, whose text names no
 * poster, so no wallet address is needed to build the call.
 *
 * Each call writes a new draft with its own reference, so its own hash:
 * anyone handing prompts to several people asks once per person, or with
 * `?count=` up to ten at a time. `prompt` is the message to paste into AI
 * Pro, unchanged. The draft is kept for its post: the sweep publishes it
 * as its poster's request once the board's events show it, and
 * `GET /api/briefs/board/draft/{id}` answers sooner for a page watching it.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const asked = new URL(request.url).searchParams.get('count');
  const count = asked === null ? 1 : Number(asked);
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) return NextResponse.json({ error: `count is a whole number from 1 to ${MAX_COUNT}.` }, { status: 400 });

  /* Room for one person handing out prompts to a group chat, about forty in a few minutes, and no more. */
  for (let i = 0; i < count; i += 1) {
    const rate = consumeRateLimit(`brief-board-draft:${requestClientKey(request)}`, { limit: 50, windowMs: 5 * 60_000 });
    if (!rate.allowed) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429, headers: { 'retry-after': String(rate.retryAfterSeconds) } });
  }

  const board = boardContract();
  if (!board) return NextResponse.json({ error: 'PokterBoard is not open yet.' }, { status: 409 });

  try {
    const drafts = createBoardDrafts(count);
    if (!drafts) return NextResponse.json({ error: 'USDT is not offered for hiring on BNB Chain here, so no request can be drafted.' }, { status: 409 });
    const origin = originOf(request);
    const shown = drafts.map((draft) => draftJson(draft, board.address, origin));
    return NextResponse.json(asked === null ? shown[0] : { drafts: shown }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: `The request could not be drafted: ${logAndPublic('briefs/board/draft', error)}` }, { status: 502 });
  }
}

function draftJson(draft: BoardDraft, board: `0x${string}`, origin: string) {
  const call = boardDraftCall(draft, board);
  const { content } = draft;
  return {
    id: draft.id,
    ref: draft.ref,
    content: {
      title: content.title,
      brief: content.brief,
      acceptance: content.acceptance,
      failSignals: content.failSignals,
      budgetU: content.budgetU,
      paymentToken: content.paymentToken,
      chainId: content.chainId,
      deliverDays: content.deliverDays,
      category: content.category ?? null,
    },
    answeredBy: draftAnswerer(content, TOUCHSTONE_PRICE_U, freeChecksOn(process.env.HOUSE_FREE_CHECKS)),
    /* The exact text the post commits to: its keccak256 is `briefHash`, the hash in the call. */
    text: draft.text,
    briefHash: draft.briefHash,
    call,
    prompt: aiProPostMessage({ board, data: call.data, title: content.title }),
    createdAt: draft.createdAt,
    /* Kept for its post until then; after that a post of it is not published. */
    keptUntil: new Date(Date.parse(draft.createdAt) + DRAFT_LIFETIME_MS).toISOString(),
    boardExpiresAt: new Date(draft.boardExpiry * 1000).toISOString(),
    status: `${origin}/api/briefs/board/draft/${draft.id}`,
    /* Where the request will be once posted. Nothing is there before. */
    page: `${origin}/requests/${draft.requestId}`,
  };
}
