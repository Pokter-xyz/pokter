import { SHARE_TONES } from '@/features/wrapped/cards/deck';
import { wrappedFor } from '@/lib/wrapped/data';
import { IMAGE_TTL_MS } from '@/lib/wrapped/image';
import { previewPng } from '@/lib/wrapped/preview';

/**
 * The image a shared link unfurls as, on the ground named in its address.
 *
 * A route rather than an `opengraph-image` file because the ground is the
 * sharer's choice and travels in the link; the page's metadata points here.
 * Reads stored figures only, like everything else under this address.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ chainId: string; tokenId: string; tone: string }> }) {
  const { chainId, tokenId, tone } = await params;
  const chain = Number(chainId);
  const ground = SHARE_TONES.find((offered) => offered === tone);
  if ((chain !== 56 && chain !== 97) || !/^\d{1,12}$/.test(tokenId) || !ground) return new Response('Not found', { status: 404 });

  const agent = await wrappedFor(chain, tokenId).catch(() => null);
  if (!agent) return new Response('Not found', { status: 404 });

  return new Response(await previewPng(agent, ground), { headers: { 'content-type': 'image/png', 'cache-control': `public, max-age=${IMAGE_TTL_MS / 1000}` } });
}
