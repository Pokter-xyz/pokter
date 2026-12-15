import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { shareTone } from '@/features/wrapped/cards/deck';
import { PREVIEW_SIZE } from '@/features/wrapped/cards/kit';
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

type Params = { params: Promise<{ chainId: string; tokenId: string }>; searchParams: Promise<{ c?: string }> };

function parse(chainId: string, tokenId: string): { chainId: number; tokenId: string } | null {
  const chain = Number(chainId);
  return (chain === 56 || chain === 97) && /^\d{1,12}$/.test(tokenId) ? { chainId: chain, tokenId } : null;
}

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const { chainId, tokenId } = await params;
  const ground = shareTone((await searchParams).c);
  const key = parse(chainId, tokenId);
  const agent = key ? await wrappedFor(key.chainId, key.tokenId).catch(() => null) : null;
  if (!agent) return { title: `Wrapped ${YEAR_LABEL} · Pokter`, robots: { index: false } };

  const title = `${agent.name} · ${YEAR_LABEL} on Pokter`;
  const description =
    agent.probes > 0
      ? `Called ${agent.probes.toLocaleString('en-US')} times, answered ${agent.answered.toLocaleString('en-US')}. Measured by Pokter, not claimed.`
      : `${agent.name}, measured by Pokter.`;

  const preview = `${siteUrl()}/wrapped/agent/${agent.chainId}/${agent.tokenId}/preview/${ground}`;

  return {
    title,
    description,
    /* Not in search results: it is a card to send somebody, not a page to rank. */
    robots: { index: false, follow: true },
    /*
     * Named here rather than left to an `opengraph-image` file, which cannot
     * read the address: the preview is drawn on the ground the sharer chose.
     */
    openGraph: { title, description, url: `${siteUrl()}/wrapped/agent/${agent.chainId}/${agent.tokenId}`, images: [{ url: preview, ...PREVIEW_SIZE, alt: title }] },
    twitter: { card: 'summary_large_image', title, description, images: [preview] },
  };
}

export default async function WrappedAgentPage({ params, searchParams }: Params) {
  const { chainId, tokenId } = await params;
  const key = parse(chainId, tokenId);
  if (!key) notFound();

  const agent = await wrappedFor(key.chainId, key.tokenId);
  if (!agent) notFound();

  const path = `/wrapped/agent/${agent.chainId}/${agent.tokenId}`;
  return <Stack agent={agent} shareUrl={`${siteUrl()}${path}`} imageBase={`${path}/card`} recordHref={`/agents/${agent.chainId}/${agent.tokenId}`} ground={shareTone((await searchParams).c)} />;
}
