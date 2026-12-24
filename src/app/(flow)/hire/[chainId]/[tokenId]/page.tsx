import type { Metadata } from 'next';

import { briefFromLink, currencyFromLink, HireContents } from '@/features/hire/HireContents';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Hire' };

/**
 * The hire flow as its own page: what a shared link, a refresh or "Open as
 * a page" loads. Opened from inside the site it is intercepted and shown
 * over the catalogue instead; both render `HireContents`.
 */
export default async function HirePage({
  params,
  searchParams,
}: {
  params: Promise<{ chainId: string; tokenId: string }>;
  searchParams: Promise<{ escrow?: string; task?: string; proposal?: string; pay?: string }>;
}) {
  const [{ chainId, tokenId }, { escrow, task, proposal, pay }] = await Promise.all([params, searchParams]);
  return <HireContents chainId={Number(chainId)} tokenId={tokenId} escrow={escrow} initialTask={briefFromLink(task)} initialCurrency={currencyFromLink(pay)} proposalId={proposal} />;
}
