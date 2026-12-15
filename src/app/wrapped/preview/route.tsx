import { wrappedFor } from '@/lib/wrapped/data';
import { IMAGE_TTL_MS } from '@/lib/wrapped/image';
import { longestRecords } from '@/lib/wrapped/longest';
import { pickerPreviewPng } from '@/lib/wrapped/preview';

/**
 * The image a link to the picker unfurls as: its question, beside real
 * cards from the agent with the longest record, the same example the page
 * itself shows. With no such agent there are no cards to draw, and the
 * link falls back to the site's own image.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const [first] = await longestRecords().catch(() => []);
  const example = first ? await wrappedFor(first.chainId, first.tokenId).catch(() => null) : null;
  if (!example) return Response.redirect(new URL('/opengraph-image.png', request.url), 302);

  return new Response(await pickerPreviewPng(example), { headers: { 'content-type': 'image/png', 'cache-control': `public, max-age=${IMAGE_TTL_MS / 1000}` } });
}
