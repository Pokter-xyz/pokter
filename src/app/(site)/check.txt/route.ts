import { getAddress, isAddress } from 'viem';

import { POST as prepareHireRoute } from '@/app/api/hire/prepare/route';
import { POST as quoteForBriefRoute } from '@/app/api/hire/quote/route';
import { POST as jobsIndexRoute } from '@/app/api/jobs/index/route';
import { POST as notifyFundedRoute } from '@/app/api/notify-funded/route';
import { logAndPublic } from '@/lib/api/public-error';
import { tokenCheckUrl } from '@/lib/board/ai-pro-message';
import { readHireFunds, readStableBalances } from '@/lib/board/hire-funds-read';
import { hireCallReply, hireFundedReply, hireRefusedReply, hireShortReply, hireStoppedReply, hireWaitingReply } from '@/lib/board/hire-reply';
import { tokenCheckStep, type TokenCheckDeps } from '@/lib/check/token-check-server';
import { describeSeconds } from '@/lib/erc8183/deadline';
import { disputeWindowSeconds } from '@/lib/erc8183/dispute-window';
import { AGENTIC_CHAIN_ID } from '@/lib/hire/agentic';
import { innerRequestFor } from '@/lib/api/inner-request';
import { agenticNextFor } from '@/lib/hire/agentic-server';
import { readMainnetToken } from '@/lib/house/mainnet-read';
import { siteUrl } from '@/lib/site';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 40;

/**
 * A token check in one step, for Binance AI Pro to fetch from one prompt
 * (`aiProCheckPrompt`): `/check.txt?wallet=0x…&token=0x…`, and `&again=1`
 * to start a lapsed hire over at a fresh price.
 *
 * It hires Touchstone, Pokter's token-check agent, for that one token,
 * directly: no request on PokterBoard and no proposal to wait for. Each
 * fetch gives the next contract call, read from the chain, in the same
 * words as a board hire (`hire-reply.ts`), until the job is funded and
 * the report is on its page.
 *
 * Outside `/api/` for the same reason as `/board/try.txt`: an assistant's
 * fetcher that honours robots.txt would refuse an `/api/` link. Every
 * answer meant for the holder is a 200, with what happened in
 * `x-pokter-status`.
 */
function reply(body: string, status: string, code = 200, extra: Record<string, string> = {}): Response {
  return new Response(`${body}\n`, {
    status: code,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-pokter-status': status, ...extra },
  });
}

function usage(origin: string, wallet: string | null, token: string | null): string {
  return [
    ...(wallet && !isAddress(wallet, { strict: false }) ? [`"${wallet.slice(0, 80)}" is not a wallet address.`] : []),
    ...(token && !isAddress(token, { strict: false }) ? [`"${token.slice(0, 80)}" is not a token address.`] : []),
    'Pokter checks one BNB Chain token before a buy: Touchstone, Pokter’s token-check agent, simulates a buy and a sell, measures the taxes, reads what the owner can still change and how deep the liquidity is.',
    'Add the Agentic Wallet that pays, and the token’s contract address:',
    tokenCheckUrl(origin, '0x...', '0x...'),
  ].join('\n');
}

export async function GET(request: Request): Promise<Response> {
  const rate = consumeRateLimit(`token-check:${requestClientKey(request)}`, { limit: 120, windowMs: 10 * 60_000 });
  if (!rate.allowed) return reply('Too many requests from here. Try again in a minute. Nothing was sent.', 'limited', 429, { 'retry-after': String(rate.retryAfterSeconds) });

  const origin = siteUrl();
  const url = new URL(request.url);
  const givenWallet = url.searchParams.get('wallet')?.trim() || null;
  const givenToken = url.searchParams.get('token')?.trim() || null;
  if (!givenWallet || !givenToken || !isAddress(givenWallet, { strict: false }) || !isAddress(givenToken, { strict: false })) {
    return reply(usage(origin, givenWallet, givenToken), 'usage');
  }
  const wallet = getAddress(givenWallet);
  const token = getAddress(givenToken);
  const perWallet = consumeRateLimit(`token-check-wallet:${wallet.toLowerCase()}`, { limit: 12, windowMs: 60_000 });
  if (!perWallet.allowed) return reply('Too many requests for this wallet. Try again in a minute. Nothing was sent.', 'limited', 429, { 'retry-after': String(perWallet.retryAfterSeconds) });

  const link = tokenCheckUrl(origin, wallet, token);
  const inner = innerRequestFor(request);
  const deps: TokenCheckDeps = {
    readToken: readMainnetToken,
    stables: readStableBalances,
    funds: readHireFunds,
    prepare: async (body) => {
      const response = await prepareHireRoute(inner('/api/hire/prepare', body));
      const answer = (await response.json().catch(() => ({}))) as { requestKey?: string; state?: string; error?: string; message?: string };
      if (answer.requestKey && (response.ok || answer.state === 'funded')) return { ok: true, requestKey: answer.requestKey };
      return { ok: false, reason: `Pokter could not prepare the check: ${answer.error ?? answer.message ?? 'Touchstone did not give a price for it.'} Nothing was sent.` };
    },
    next: ({ requestKey, wallet: from, searchFrom, deliverDays }) =>
      agenticNextFor({ requestKey, wallet: from, jobId: null, searchFrom, deliverDays, inner, routes: { quote: quoteForBriefRoute, index: jobsIndexRoute, notify: notifyFundedRoute } }),
  };

  try {
    const again = ['1', 'true', 'yes'].includes((url.searchParams.get('again') ?? '').toLowerCase());
    const outcome = await tokenCheckStep(wallet, token, { again }, deps);
    switch (outcome.kind) {
      case 'refused':
      case 'needs-inputs':
        return reply(hireRefusedReply(outcome.reason), 'refused');
      case 'waiting':
        return reply(hireWaitingReply(origin, wallet, outcome.choice.bidId, outcome.givenAt, link), 'waiting');
      case 'short':
        return reply(hireShortReply({ origin, wallet, choice: outcome.choice, verdict: outcome.verdict, link, priced: 'asks' }), 'short');
      case 'stopped':
        return reply(hireStoppedReply({ origin, wallet, bidId: outcome.choice.bidId, reason: outcome.reason, lapsed: outcome.lapsed, link }), outcome.lapsed ? 'lapsed' : 'stopped');
      case 'funded': {
        const window = await disputeWindowSeconds(AGENTIC_CHAIN_ID)
          .then((seconds) => describeSeconds(seconds))
          .catch(() => null);
        return reply(
          [
            hireFundedReply({ origin, wallet, choice: outcome.choice, jobId: outcome.jobId, reviewWindow: window }),
            'Touchstone usually answers within a minute of funding: open the job link above to read its verdict and every reason for it.',
          ].join('\n'),
          'funded',
        );
      }
      case 'call':
        return reply(
          [
            ...(outcome.next.number === 1 ? [`Touchstone by Pokter checks ${outcome.label} for ${outcome.choice.price}, paid into ERC-8183 escrow and released to it only after it delivers.`] : []),
            hireCallReply({
              origin,
              wallet,
              choice: outcome.choice,
              step: { number: outcome.next.number, of: outcome.next.of, name: outcome.next.step },
              call: outcome.next.call,
              expect: outcome.next.expect,
              fundBy: outcome.next.fundBy,
              link,
            }),
          ].join('\n'),
          `step-${outcome.next.step}`,
        );
    }
  } catch (error) {
    return reply(`Pokter could not prepare the check just now: ${logAndPublic('check.txt', error)} Try again in a minute. Nothing was sent.`, 'error', 502);
  }
}
