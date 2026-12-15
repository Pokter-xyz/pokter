import { shareTone } from '@/features/wrapped/cards/deck';
import { wrappedFor } from '@/lib/wrapped/data';
import { cardPng, IMAGE_TTL_MS } from '@/lib/wrapped/image';

/**
 * One card as an image: the part of a year that actually travels.
 *
 * A link unfurls into one picture and is scrolled past; a card somebody
 * saved and attached is the post. So every card on the page has a PNG at
 * its own address, drawn from the same description the page draws, and
 * `?download` hands it over as a file rather than opening it. The year
 * card is drawn on whichever ground `?tone` names.
 *
 * Like the page, this reads stored figures only and calls nobody. A card
 * is drawn once and kept for as long as its figures are, so one passed
 * round a group chat costs one drawing.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ chainId: string; tokenId: string; key: string }> };

export async function GET(request: Request, { params }: Params) {
  const { chainId, tokenId, key } = await params;
  const chain = Number(chainId);
  if ((chain !== 56 && chain !== 97) || !/^\d{1,12}$/.test(tokenId)) return new Response('Not found', { status: 404 });

  const agent = await wrappedFor(chain, tokenId).catch(() => null);
  if (!agent) return new Response('Not found', { status: 404 });

  const query = new URL(request.url).searchParams;
  const png = await cardPng(agent, key, shareTone(query.get('tone')));
  if (!png) return new Response('Not found', { status: 404 });

  const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': `public, max-age=${IMAGE_TTL_MS / 1000}` };
  if (query.has('download')) {
    headers['content-disposition'] = `attachment; filename="pokter-wrapped-2026-${chain}-${tokenId}-${key}.png"`;
  }

  return new Response(png, { headers });
}
