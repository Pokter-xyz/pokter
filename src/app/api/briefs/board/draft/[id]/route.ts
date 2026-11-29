import { NextResponse } from 'next/server';

import { originOf } from '@/lib/api/origin';
import { logAndPublic } from '@/lib/api/public-error';
import { boardDraftStatus } from '@/lib/board/drafts-server';
import { boardContract } from '@/lib/board/server';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * Whether a draft from `POST /api/briefs/board/draft` has been posted on
 * PokterBoard, asked by the page that made it every fifteen seconds or so.
 * The board's recent events are searched for its hash; once found and
 * checked, the request is published as its poster's, here or by the sweep,
 * whichever sees it first, and this answers with it.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const rate = consumeRateLimit(`brief-board-draft-status:${requestClientKey(request)}`, { limit: 30, windowMs: 60_000 });
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 });

  const { id } = await params;
  const board = boardContract();
  if (!board) return NextResponse.json({ error: 'PokterBoard is not open yet.' }, { status: 409 });

  try {
    const status = await boardDraftStatus(id, board.address);
    if (!status) return NextResponse.json({ error: 'No such draft. Drafts are kept for a week.' }, { status: 404 });
    if (status.status === 'expired') return NextResponse.json({ status: 'expired', error: 'This draft is no longer kept for a post. Ask for a new one.' }, { status: 410 });
    if (status.status === 'posted') return NextResponse.json({ status: 'posted', requestId: status.requestId, page: `${originOf(request)}/requests/${status.requestId}` });
    return NextResponse.json({ status: 'waiting' });
  } catch (error) {
    return NextResponse.json({ error: `The board could not be read just now: ${logAndPublic('briefs/board/draft-status', error)}` }, { status: 502 });
  }
}
