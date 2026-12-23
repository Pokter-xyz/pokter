import { NextResponse } from 'next/server';
import { getAddress, isAddress } from 'viem';

import { POST as jobsIndexRoute } from '@/app/api/jobs/index/route';
import { POST as notifyFundedRoute } from '@/app/api/notify-funded/route';
import { POST as quoteForBriefRoute } from '@/app/api/hire/quote/route';
import { AGENTIC_CHAIN_ID } from '@/lib/hire/agentic';
import { innerRequestFor } from '@/lib/api/inner-request';
import { agenticNextFor } from '@/lib/hire/agentic-server';
import { logAndPublic } from '@/lib/api/public-error';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 40;

/**
 * The next call of a prepared hire, for a wallet that signs one call at a
 * time after its owner sees a preview: an Agentic Wallet, driven through
 * its CLI by the owner's own assistant (`lib/hire/agentic.ts`).
 *
 * Unsigned, and for the owner's own wallet to preview and approve. Pokter
 * holds no key and sends nothing: the wallet simulates each call and shows
 * its owner what it does before they approve it. Kept off the MCP tool list
 * on purpose, so no tool there ever returns a transaction.
 *
 * Read from the chain on every request, so asking again after a call landed
 * moves to the next one, and asking again after one failed offers it again.
 * Once the job is funded, Pokter indexes it against the request and tells
 * the agent, through the same routes the browser hire uses
 * (`lib/hire/agentic-server.ts`, shared with `/board/hire.txt`).
 */
export async function POST(request: Request): Promise<NextResponse> {
  const rate = consumeRateLimit(`hire-agentic:${requestClientKey(request)}`, { limit: 30, windowMs: 60_000 });
  if (!rate.allowed) return NextResponse.json({ error: 'Too many requests. Wait a moment and try again.' }, { status: 429, headers: { 'retry-after': String(rate.retryAfterSeconds) } });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const key = typeof body?.requestKey === 'string' ? body.requestKey : '';
  const wallet = typeof body?.wallet === 'string' ? body.wallet : '';
  const jobId = typeof body?.jobId === 'string' || typeof body?.jobId === 'number' ? String(body.jobId) : null;
  const searchFrom = typeof body?.searchFrom === 'string' || typeof body?.searchFrom === 'number' ? String(body.searchFrom) : null;
  if (!/^phr_[0-9a-f]{32}$/.test(key) || !isAddress(wallet, { strict: false }) || (jobId !== null && !/^\d{1,18}$/.test(jobId)) || (searchFrom !== null && !/^\d{1,18}$/.test(searchFrom))) {
    return NextResponse.json({ error: 'requestKey (from prepare_hire) and wallet are required; jobId and searchFrom are optional numbers.' }, { status: 400 });
  }

  try {
    const answer = await agenticNextFor({
      requestKey: key,
      wallet: getAddress(wallet),
      jobId,
      searchFrom,
      inner: innerRequestFor(request),
      routes: { quote: quoteForBriefRoute, index: jobsIndexRoute, notify: notifyFundedRoute },
    });
    if (!answer.ok) return NextResponse.json({ error: answer.error }, { status: answer.status });
    const { next } = answer;
    if (next.state === 'call') {
      return NextResponse.json({
        ...next,
        call: { binanceChainId: String(AGENTIC_CHAIN_ID), ...next.call },
        preview: `baw contract-call preview --binanceChainId ${AGENTIC_CHAIN_ID} --from ${getAddress(wallet)} --to ${next.call.to} --value 0 --inputData ${next.call.data} --json`,
      });
    }
    return NextResponse.json(next);
  } catch (error) {
    return NextResponse.json({ error: `The next call could not be worked out: ${logAndPublic('hire/agentic', error)}` }, { status: 502 });
  }
}
