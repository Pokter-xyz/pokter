import { ImageResponse } from 'next/og';

import { deckFor, renderCard, shareTone } from '@/features/wrapped/cards/deck';
import { SHEET } from '@/features/wrapped/cards/kit';
import { wrappedFor } from '@/lib/wrapped/data';
import { cardFonts, IMAGE_KIT } from '@/lib/wrapped/image';

/**
 * One card as an image: the part of a year that actually travels.
 *
 * A link unfurls into one picture and is scrolled past; a card somebody
 * saved and attached is the post. So every card on the page has a PNG at
 * its own address, drawn from the same description the page draws, and
 * `?download` hands it over as a file rather than opening it. The year
 * card is drawn on whichever ground `?tone` names.
 *
 * Like the page, this reads stored figures only and calls nobody. It is
 * cached for a minute: long enough that a card passed round a group chat
 * is drawn once, short enough that it is never far behind the page.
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

  const deck = deckFor(agent);
  const index = deck.findIndex((card) => card.key === key);
  if (index < 0) return new Response('Not found', { status: 404 });

  const query = new URL(request.url).searchParams;
  const headers: Record<string, string> = { 'cache-control': 'public, max-age=60' };
  if (query.has('download')) {
    headers['content-disposition'] = `attachment; filename="pokter-wrapped-2026-${chain}-${tokenId}-${key}.png"`;
  }

  return new ImageResponse(renderCard(agent, deck, index, IMAGE_KIT, shareTone(query.get('tone'))), { ...SHEET, fonts: await cardFonts(), headers });
}
