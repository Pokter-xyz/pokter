import { getAddress, isAddress, type Address } from 'viem';

import { POST as prepareHireRoute } from '@/app/api/hire/prepare/route';
import { POST as quoteForBriefRoute } from '@/app/api/hire/quote/route';
import { POST as jobsIndexRoute } from '@/app/api/jobs/index/route';
import { POST as notifyFundedRoute } from '@/app/api/notify-funded/route';
import { proposalCards } from '@/features/briefs/proposal-cards';
import { logAndPublic } from '@/lib/api/public-error';
import { readHireFunds } from '@/lib/board/hire-funds-read';
import { boardHireChoices, boardHireStep, type HireDeps } from '@/lib/board/hire-server';
import {
  hireCallReply,
  hireChoicesReply,
  hireFundedReply,
  hireNoProposalsReply,
  hireNeedsInputsReply,
  hireNoRequestsReply,
  hireRefusedReply,
  hireShortReply,
  hireStoppedReply,
  hireUsageReply,
  hireWaitingReply,
  type HireQuestion,
} from '@/lib/board/hire-reply';
import { describeSeconds } from '@/lib/erc8183/deadline';
import { disputeWindowSeconds } from '@/lib/erc8183/dispute-window';
import { AGENTIC_CHAIN_ID } from '@/lib/hire/agentic';
import { innerRequestFor } from '@/lib/api/inner-request';
import { agenticNextFor } from '@/lib/hire/agentic-server';
import { siteUrl } from '@/lib/site';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 40;

/**
 * Hire the agent a holder chooses for their PokterBoard request, from
 * Binance AI Pro, in plain text (`aiProHirePrompt`):
 * `/board/hire.txt?wallet=0x…` lists the proposals on the wallet's
 * requests, each with its own link; `&proposal=<id>` answers with the next
 * contract call of that hire, read from the chain, until the job is funded
 * (`lib/board/hire-server.ts`). `&again=1` starts from a new job after the
 * agent's signed price lapsed.
 *
 * Unsigned. Pokter sends nothing and holds no key: AI Pro previews each
 * call from the holder's wallet and sends it only once they confirm. The
 * calls are the ones `/api/hire/agentic` gives an assistant driving the
 * wallet's CLI, built by the same code.
 *
 * As `/board/try.txt`: outside `/api/` so a fetcher that honours robots.txt
 * opens it, `noindex`, and every answer meant for the holder is a 200 with
 * its outcome in `x-pokter-status`. Limits are per client, generous for an
 * assistant's shared servers, and per wallet.
 */
function reply(body: string, status: string, code = 200, extra: Record<string, string> = {}): Response {
  return new Response(`${body}\n`, {
    status: code,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-pokter-status': status, ...extra },
  });
}

export async function GET(request: Request): Promise<Response> {
  const rate = consumeRateLimit(`board-hire:${requestClientKey(request)}`, { limit: 120, windowMs: 10 * 60_000 });
  if (!rate.allowed) return reply('Too many requests from here. Try again in a minute. Nothing was sent.', 'limited', 429, { 'retry-after': String(rate.retryAfterSeconds) });

  const origin = siteUrl();
  const url = new URL(request.url);
  const given = url.searchParams.get('wallet')?.trim() || null;
  if (!given || !isAddress(given, { strict: false })) return reply(hireUsageReply(origin, given), 'usage');
  const wallet = getAddress(given);
  const perWallet = consumeRateLimit(`board-hire-wallet:${wallet.toLowerCase()}`, { limit: 12, windowMs: 60_000 });
  if (!perWallet.allowed) return reply('Too many requests for this wallet. Try again in a minute. Nothing was sent.', 'limited', 429, { 'retry-after': String(perWallet.retryAfterSeconds) });

  const inner = innerRequestFor(request);
  const deps: HireDeps = {
    cards: async (bids) =>
      (await proposalCards(bids)).map((card) => ({
        bid: card.bid,
        name: card.name,
        board: card.board,
        /* The row was already read for the card; dropping it here is what left a Failing agent looking like a price. */
        evidence: card.row ? { verdict: card.row.verdict, rate: card.row.rate, probes: card.row.probes, sinceAnswer: card.row.sinceAnswer, awaitingAgent: card.row.awaitingAgent, outsideCompleted: card.row.paid.outsideCompleted } : null,
      })),
    prepare: async (body) => {
      const response = await prepareHireRoute(inner('/api/hire/prepare', body));
      const answer = (await response.json().catch(() => ({}))) as { requestKey?: string; state?: string; error?: string; message?: string; questions?: HireQuestion[] };
      if (answer.requestKey && (response.ok || answer.state === 'funded')) return { ok: true, requestKey: answer.requestKey };
      return {
        ok: false,
        reason: `Pokter could not prepare the hire: ${answer.error ?? answer.message ?? 'the agent did not give a price for this request.'}`,
        /* Carried rather than dropped: the sentence says "answer these", and these are them. */
        questions: Array.isArray(answer.questions) ? answer.questions : undefined,
      };
    },
    next: ({ requestKey, wallet: from, searchFrom, deliverDays }) =>
      agenticNextFor({ requestKey, wallet: from, jobId: null, searchFrom, deliverDays, inner, routes: { quote: quoteForBriefRoute, index: jobsIndexRoute, notify: notifyFundedRoute } }),
    funds: readHireFunds,
  };
  const window = () =>
    disputeWindowSeconds(AGENTIC_CHAIN_ID)
      .then((seconds) => describeSeconds(seconds))
      .catch(() => null);

  const proposal = url.searchParams.get('proposal')?.trim() || null;
  try {
    if (!proposal) return await listReply(origin, wallet, deps, window);
    const again = ['1', 'true', 'yes'].includes((url.searchParams.get('again') ?? '').toLowerCase());
    /* `a.<field>=<answer>`, as `hireNeedsInputsReply` writes the link. An answer left as its placeholder was never answered. */
    const answers: Record<string, string> = {};
    for (const [param, value] of url.searchParams) {
      if (!param.startsWith('a.') || param.length <= 2) continue;
      const given = value.trim();
      if (given && !/^[A-Z][A-Z0-9_]*$/.test(given)) answers[param.slice(2)] = given.slice(0, 2_000);
    }
    const outcome = await boardHireStep(wallet, proposal, { again, answers }, deps);
    switch (outcome.kind) {
      case 'refused':
        return reply(hireRefusedReply(outcome.reason), 'refused');
      case 'waiting':
        return reply(hireWaitingReply(origin, wallet, outcome.choice.bidId, outcome.givenAt), 'waiting');
      case 'needs-inputs':
        return reply(hireNeedsInputsReply({ origin, wallet, choice: outcome.choice, message: outcome.reason, questions: outcome.questions }), 'needs-inputs');
      case 'short':
        return reply(hireShortReply({ origin, wallet, choice: outcome.choice, verdict: outcome.verdict }), 'short');
      case 'stopped':
        return reply(hireStoppedReply({ origin, wallet, bidId: outcome.choice.bidId, reason: outcome.reason, lapsed: outcome.lapsed }), outcome.lapsed ? 'lapsed' : 'stopped');
      case 'funded':
        return reply(hireFundedReply({ origin, wallet, choice: outcome.choice, jobId: outcome.jobId, reviewWindow: await window() }), 'funded');
      case 'call':
        return reply(
          hireCallReply({
            origin,
            wallet,
            choice: outcome.choice,
            step: { number: outcome.next.number, of: outcome.next.of, name: outcome.next.step },
            call: outcome.next.call,
            expect: outcome.next.expect,
            fundBy: outcome.next.fundBy,
          }),
          `step-${outcome.next.step}`,
        );
    }
  } catch (error) {
    return reply(`Pokter could not work out the next step just now: ${logAndPublic('board/hire', error)} Try again in a minute. Nothing was sent.`, 'error', 502);
  }
}

async function listReply(origin: string, wallet: Address, deps: HireDeps, window: () => Promise<string | null>): Promise<Response> {
  const outcome = await boardHireChoices(wallet, deps);
  if (outcome.kind === 'no-requests') return reply(hireNoRequestsReply(origin, wallet), 'no-requests');
  if (outcome.kind === 'no-proposals') return reply(hireNoProposalsReply(origin, wallet, outcome.requests, outcome.hired), outcome.hired.length > 0 ? 'hired' : 'no-proposals');
  return reply(hireChoicesReply({ origin, wallet, choices: outcome.choices, hired: outcome.hired, reviewWindow: await window() }), 'choices');
}
