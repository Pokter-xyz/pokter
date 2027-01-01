import { rssFeed } from '@/lib/blog/feed';
import { siteUrl } from '@/lib/site';

export const dynamic = 'force-static';

export function GET(): Response {
  return new Response(rssFeed(siteUrl()), { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } });
}
