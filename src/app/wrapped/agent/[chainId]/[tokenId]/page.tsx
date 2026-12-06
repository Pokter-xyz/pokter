import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CallField } from '@/features/wrapped/CallField';
import { Stack } from '@/features/wrapped/Stack';
import { siteUrl } from '@/lib/site';
import { wrappedFor, YEAR_LABEL } from '@/lib/wrapped/data';

/**
 * One agent's year, outside the site's chrome so it fills the screen.
 *
 * Dynamic, and deliberately: the figures move with every sweep, and a page
 * whose whole claim is that the numbers were measured should not serve a
 * copy taken at build time, when the probe store on a build machine is
 * empty.
 */
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ chainId: string; tokenId: string }> };

function parse(chainId: string, tokenId: string): { chainId: number; tokenId: string } | null {
  const chain = Number(chainId);
  return (chain === 56 || chain === 97) && /^\d{1,12}$/.test(tokenId) ? { chainId: chain, tokenId } : null;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { chainId, tokenId } = await params;
  const key = parse(chainId, tokenId);
  const agent = key ? await wrappedFor(key.chainId, key.tokenId).catch(() => null) : null;
  if (!agent) return { title: `Wrapped ${YEAR_LABEL} · Pokter`, robots: { index: false } };

  const title = `${agent.name} · ${YEAR_LABEL} on Pokter`;
  const description =
    agent.probes > 0
      ? `Called ${agent.probes.toLocaleString('en-US')} times, answered ${agent.answered.toLocaleString('en-US')}. Measured by Pokter, not claimed.`
      : `${agent.name}, measured by Pokter.`;

  return {
    title,
    description,
    /* Not in search results: it is a card to send somebody, not a page to rank. */
    robots: { index: false, follow: true },
    openGraph: { title, description, url: `${siteUrl()}/wrapped/agent/${agent.chainId}/${agent.tokenId}` },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function WrappedAgentPage({ params }: Params) {
  const { chainId, tokenId } = await params;
  const key = parse(chainId, tokenId);
  if (!key) notFound();

  const agent = await wrappedFor(key.chainId, key.tokenId);
  if (!agent) notFound();

  return (
    <div className="relative isolate min-h-dvh bg-[var(--band)]">
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0">
        <CallField answered={agent.answered} missed={agent.probes - agent.answered} seed={Number(agent.tokenId) % 97} />
        {/* The field is the record, but the words have to win: it is dimmed where they sit. */}
        <div className="absolute inset-0 bg-[radial-gradient(115%_75%_at_30%_78%,var(--band)_12%,rgb(17_18_20/0.82)_45%,transparent_78%)]" />
      </div>
      <Stack agent={agent} shareUrl={`${siteUrl()}/wrapped/agent/${agent.chainId}/${agent.tokenId}`} />
    </div>
  );
}
