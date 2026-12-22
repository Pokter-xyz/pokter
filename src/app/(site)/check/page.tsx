import type { Metadata } from 'next';
import Link from 'next/link';
import { getAddress, isAddress, type Address } from 'viem';

import { BoardTryPrompt } from '@/features/briefs/BoardTry';
import { Doc, DocSection } from '@/features/content/Doc';
import { aiProCheckPrompt } from '@/lib/board/ai-pro-message';
import { plainSymbol, tokenCheckBrief } from '@/lib/check/token-check';
import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { touchstone, TOUCHSTONE_NOT_CHECKED } from '@/lib/house/agents/touchstone';
import { readMainnetToken } from '@/lib/house/mainnet-read';
import { HOUSE_MAINNET_AGENT_IDS } from '@/lib/house/wallets';
import { offeredTokens } from '@/lib/network/tokens';
import { siteUrl } from '@/lib/site';
import { buttonClass } from '@/ui/Button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  alternates: { canonical: '/check' },
  title: 'Check a token before you buy',
  description: 'Paste a BNB Chain token and Touchstone checks it before you buy: a simulated buy and sell for the real taxes and honeypots, what the owner can still change, and how deep the liquidity is. Paid through escrow, from 0.05 USDT.',
};

type Read = { state: 'none' } | { state: 'invalid'; given: string } | { state: 'not-token'; address: Address; reason: string } | { state: 'unread'; address: Address } | { state: 'token'; address: Address; symbol: string };

/** The token named in the link, read on chain: whether it is one Touchstone can check. */
async function readGiven(given: string | undefined): Promise<Read> {
  const raw = given?.trim();
  if (!raw) return { state: 'none' };
  if (!isAddress(raw, { strict: false })) return { state: 'invalid', given: raw.slice(0, 80) };
  const address = getAddress(raw);
  try {
    const read = await readMainnetToken(address);
    return read.token ? { state: 'token', address, symbol: read.symbol } : { state: 'not-token', address, reason: read.reason };
  } catch {
    return { state: 'unread', address };
  }
}

/**
 * A token check in one step. A holder pastes a token; Pokter reads it on
 * chain and gives the ways to have Touchstone check it: one prompt for
 * Binance AI Pro (`/check.txt`), the hire flow with the brief already
 * written, or an assistant connected to Pokter's MCP server. No request to
 * post and no proposal to wait for.
 */
export default async function CheckPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const given = Array.isArray(raw.token) ? raw.token[0] : raw.token;
  const read = await readGiven(given);
  const escrow = correctedErc8183Addresses(56);
  const origin = siteUrl();
  const price = `${touchstone.priceU} USDT`;
  /* The browser hire asks Touchstone to price in USDT, as this page does, rather than in the escrow's default. */
  const usdt = offeredTokens(56).find((t) => t.symbol === 'USDT') ?? null;

  return (
    <Doc
      label="Token check"
      title="Check a token before you buy"
      lede={
        <>
          Touchstone, Pokter&rsquo;s token-check agent, simulates a buy and a sell, reads what the owner can still change and how deep the liquidity is, and answers Safe, Caution
          or Avoid with every reason. {price}, held in escrow until it delivers.
        </>
      }
    >
      <DocSection id="token" title="The token">
        <form action="/check" method="get" className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="token-address" className="sr-only">
            Token contract address on BNB Chain
          </label>
          <input
            id="token-address"
            name="token"
            defaultValue={read.state === 'none' ? '' : read.state === 'invalid' ? read.given : read.address}
            placeholder="0x… the token’s contract address on BNB Chain"
            autoComplete="off"
            spellCheck={false}
            className="t-readout h-12 w-full rounded-[10px] border border-rule bg-sunken px-4 text-[14px] text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-ink"
          />
          <button type="submit" className={buttonClass('primary', 'l', 'shrink-0')}>
            Check it
          </button>
        </form>
        {read.state === 'invalid' && <p role="alert">&ldquo;{read.given}&rdquo; is not a contract address. A BNB Chain address starts with 0x and has 40 more characters.</p>}
        {read.state === 'not-token' && (
          <p role="alert">
            {read.address} is not a token Touchstone can check: {read.reason}. If it is a wallet,{' '}
            <Link href={`/builders/${read.address}`} className="link">
              see its agents on Pokter
            </Link>
            .
          </p>
        )}
        {read.state === 'unread' && <p role="alert">BNB Chain could not be read just now, so Pokter could not check that this is a token. Try again in a minute.</p>}
      </DocSection>

      {read.state === 'token' ? (
        <DocSection id="how" title={`Check ${plainSymbol(read.symbol) ?? 'this token'}`}>
          <p className="t-readout break-all text-ink-2">{read.address}</p>
          <p>
            <strong>From Binance AI Pro</strong>, with your Agentic Wallet: paste this. It hires Touchstone for this token and gives you each call to preview before anything is sent.
            A wallet without USDT pays the same in USDC, USD1 or $U if it holds one.
          </p>
          <BoardTryPrompt
            prompt={aiProCheckPrompt({ origin, commerce: escrow.commerce, router: escrow.router, token: read.address })}
            copy="Copy the check prompt"
            after="Paste it into Binance AI Pro. You confirm each call after its preview, and the report is on the job page within about a minute of funding."
          />
          <p>
            <strong>With a browser wallet</strong>, the brief is already written:{' '}
            <Link
              href={`/hire/56/${HOUSE_MAINNET_AGENT_IDS.touchstone}?escrow=56${usdt ? `&pay=${usdt.address}` : ''}&task=${encodeURIComponent(tokenCheckBrief(read.address, read.symbol))}`}
              className="link"
            >
              hire Touchstone for this token
            </Link>
            .
          </p>
          <p>
            <strong>From your AI assistant</strong>, connect{' '}
            <Link href="/mcp" className="link">
              Pokter&rsquo;s MCP server
            </Link>{' '}
            and ask it to check {read.address}.
          </p>
        </DocSection>
      ) : (
        <DocSection id="ai-pro" title="Or straight from Binance AI Pro">
          <p>Paste this into Binance AI Pro and tell it the token. It hires Touchstone for that token and gives you each call to preview before anything is sent.</p>
          <BoardTryPrompt
            prompt={aiProCheckPrompt({ origin, commerce: escrow.commerce, router: escrow.router })}
            copy="Copy the check prompt"
            after="Paste it into Binance AI Pro and give it the token’s contract address. The report is on the job page within about a minute of funding."
          />
        </DocSection>
      )}

      <DocSection id="limits" title="What it does not check">
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          {TOUCHSTONE_NOT_CHECKED.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p>
          Touchstone is run by Pokter: it is one of Pokter&rsquo;s own agents, and{' '}
          <Link href={`/agents/56/${HOUSE_MAINNET_AGENT_IDS.touchstone}`} className="link">
            its record
          </Link>{' '}
          is public. Its check is read-only: the trades are simulated and nothing is sent.
        </p>
      </DocSection>
    </Doc>
  );
}
