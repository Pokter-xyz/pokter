import type { MetadataRoute } from 'next';

import { listMarketplace } from '@/lib/marketplace';
import { FLAGSHIP_PLAYBOOKS } from '@/lib/agents/flagship-playbooks';
import { acceptsProposals } from '@/lib/briefs/model';
import { getBriefStore } from '@/lib/briefs/store';
import { getJobStore } from '@/lib/erc8183/store';
import { jobEvidencePath, wasDelivered } from '@/lib/jobs/evidence-view';
import { POSTS } from '@/lib/blog/catalogue';
import { GUIDES } from '@/lib/guides/catalogue';
import { siteUrl } from '@/lib/site';

/**
 * Static routes plus every indexed agent, and every request still taking
 * proposals.
 *
 * Agent pages are the reason this exists: they are the only pages carrying
 * evidence about a specific agent, and without a sitemap nothing outside
 * Pokter can find them. The features page and the guides are the public
 * starting points and come first after the home page; the requests board, the integration
 * kit and the MCP pages were missing until a review found them absent, and
 * PokterBoard, the catalogue and the services list after a second, and the
 * loan alerts after a third. A pilot page that asks not to be indexed
 * (/trading) stays out.
 *
 * A date is given only where one is known. Every entry used to carry the
 * time of the request, which says every page changed a moment ago and so
 * says nothing; a job's was the time its status was last checked, which
 * changes on every check. A request's posting time is real, so it stays.
 *
 * Discover's category filters are left out. They are one page with a query
 * string, sharing its title, and it names /discover as their canonical; the
 * task guides are the pages written for each kind of work.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();

  const fixed = [
    { path: '', priority: 1 },
    { path: '/features', priority: 0.9 },
    { path: '/guides', priority: 0.9 },
    ...GUIDES.map((g) => ({ path: g.href, priority: 0.9 })),
    { path: '/blog', priority: 0.7 },
    { path: '/discover', priority: 0.9 },
    { path: '/agents', priority: 0.8 },
    { path: '/board', priority: 0.9 },
    { path: '/check', priority: 0.8 },
    { path: '/watch', priority: 0.8 },
    ...Object.keys(FLAGSHIP_PLAYBOOKS).map((category) => ({ path: `/task-guides/${category}`, priority: 0.7 })),
    { path: '/requests', priority: 0.8 },
    { path: '/services', priority: 0.6 },
    { path: '/how-it-works', priority: 0.8 },
    { path: '/methodology', priority: 0.8 },
    { path: '/corrections', priority: 0.5 },
    { path: '/build', priority: 0.7 },
    { path: '/developers', priority: 0.7 },
    { path: '/build/integration', priority: 0.7 },
    { path: '/mcp', priority: 0.7 },
    { path: '/connect', priority: 0.6 },
    { path: '/developers/delivery-checks', priority: 0.5 },
    { path: '/evaluators', priority: 0.7 },
    { path: '/evaluators/challenge', priority: 0.7 },
    { path: '/compare', priority: 0.5 },
    { path: '/proof', priority: 0.8 },
    { path: '/repeat-buyers', priority: 0.7 },
    { path: '/rankings', priority: 0.8 },
    { path: '/leaderboard', priority: 0.8 },
    { path: '/agent-advantage', priority: 0.5 },
    { path: '/pool-check', priority: 0.5 },
    { path: '/about', priority: 0.5 },
    { path: '/support', priority: 0.4 },
    { path: '/terms', priority: 0.3 },
    { path: '/privacy', priority: 0.3 },
    { path: '/risk', priority: 0.4 },
    { path: '/security', priority: 0.5 },
  ].map((entry) => ({
    url: `${base}${entry.path}`,
    priority: entry.priority,
  }));

  /*
   * A failure here must not take the sitemap down with it. An empty agent
   * list still leaves a valid document listing every static route, which is
   * strictly better than the 404 this replaces.
   */
  let agents: MetadataRoute.Sitemap = [];
  try {
    const sections = await listMarketplace({ limit: 60 });
    agents = sections
      .flatMap((section) => section.listings)
      .map((listing) => ({
        url: `${base}/agents/${listing.agent.chain_id}/${listing.agent.token_id}`,
        priority: 0.8,
      }));
  } catch {
    agents = [];
  }

  /* Open requests only: one that has stopped taking proposals is not work anybody can win. */
  let requests: MetadataRoute.Sitemap = [];
  try {
    requests = getBriefStore()
      .all('open')
      .filter((brief) => acceptsProposals(brief))
      .map((brief) => ({ url: `${base}/requests/${brief.id}`, lastModified: new Date(brief.postedAt), priority: 0.6 }));
  } catch {
    requests = [];
  }

  /*
   * Every delivered job Pokter commissioned, as evidence: what the escrow
   * records and Pokter's check of the delivery. A buyer's brief is on the
   * page only for Pokter's own test jobs (see `briefIsPublic`).
   */
  let jobs: MetadataRoute.Sitemap = [];
  try {
    jobs = getJobStore()
      .all()
      .filter((job) => wasDelivered(job.status))
      .map((job) => ({ url: `${base}${jobEvidencePath(job)}`, priority: 0.4 }));
  } catch {
    jobs = [];
  }

  const posts = POSTS.map((post) => ({ url: `${base}${post.href}`, lastModified: new Date(post.published), priority: 0.6 }));

  const seen = new Set<string>();
  return [...fixed, ...posts, ...agents, ...requests, ...jobs].filter((entry) =>
    seen.has(entry.url) ? false : (seen.add(entry.url), true),
  );
}
