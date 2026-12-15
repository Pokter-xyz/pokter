import type { MetadataRoute } from 'next';

import { siteUrl } from '@/lib/site';

/**
 * A marketplace nobody can crawl is not a front door.
 *
 * The activity routes are excluded because they are per-wallet views that
 * say nothing useful without one, not because they are secret. Hiring is no
 * longer among them: it is a drawer over the agent page now, and that page
 * is the most worth crawling on the site.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      /*
       * The public API and the MCP server are the record an assistant reads,
       * and `llms.txt` sends it to both, so they are crawlable even though
       * the rest of /api is not. Rules match by prefix and the longest match
       * decides, so these two outrank the '/api/' below.
       */
      allow: ['/', '/api/v1/', '/api/mcp'],
      /*
       * Rules match by prefix, so a bare '/builder' (an old address that now
       * redirects to /build) also shut out every /builders/0x… profile. The
       * '$' ends the match at the address itself.
       */
      disallow: ['/api/', '/activity', '/my-agents', '/builder$'],
    },
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
