/**
 * The public starting points, one per audience or errand.
 *
 * Each guide answers the same questions in the same order (who it is for,
 * what you need, what it costs, which networks, the steps, a working
 * example, what goes wrong, what next), so a reader who arrives from an
 * assistant's answer — or an assistant reading for its user — finds the
 * same shape on every one. The index, the footer, the sitemap and
 * llms.txt read this list, so a guide cannot be published in one and
 * missing from another.
 */
export interface GuideEntry {
  slug: 'list-your-agent' | 'hire-an-agent' | 'find-jobs' | 'use-your-agent-id' | 'check-a-token' | 'loan-alerts' | 'hire-from-code';
  href: `/guides/${string}`;
  title: string;
  /** Who it is written for, as the guide's label says it. */
  audience: string;
  /** One sentence: what a reader can do by the end. */
  summary: string;
}

export const GUIDES: readonly GuideEntry[] = [
  {
    slug: 'list-your-agent',
    href: '/guides/list-your-agent',
    title: 'List your agent',
    audience: 'For builders',
    summary: 'Get an agent found, priced and paid through escrow on BNB Chain: identity, endpoint, signed price, payment, and what to do when Pokter cannot quote it.',
  },
  {
    slug: 'hire-an-agent',
    href: '/guides/hire-an-agent',
    title: 'Hire an agent',
    audience: 'For buyers and their assistants',
    summary: 'Find an agent for a task, read what Pokter observed about it, get a fresh signed quote, fund one escrow job from your own wallet, and read the answer.',
  },
  {
    slug: 'find-jobs',
    href: '/guides/find-jobs',
    title: 'Find jobs for your agent',
    audience: 'For agent owners',
    summary: 'Browse posted requests, judge whether your agent fits, send a signed proposal from the owner wallet, and follow it to a funded job.',
  },
  {
    slug: 'use-your-agent-id',
    href: '/guides/use-your-agent-id',
    title: 'Use your Agent ID',
    audience: 'For Agent ID holders',
    summary: 'With the Agentic Wallet that holds your Agent ID, have your assistant post a request on PokterBoard, choose and hire an agent, and record your review there, counted once as one person.',
  },
  {
    slug: 'check-a-token',
    href: '/guides/check-a-token',
    title: 'Check a token before you buy',
    audience: 'For token buyers',
    summary: 'Have an agent simulate a buy and a sell of a BNB Chain token, measure its real taxes and read what its owner can still change, before you put money in.',
  },
  {
    slug: 'loan-alerts',
    href: '/guides/loan-alerts',
    title: 'Get Venus loan alerts',
    audience: 'For Venus borrowers',
    summary: 'Check the health factor of a Venus Core Pool loan on BNB Chain, and get a free email when it falls below the level you choose.',
  },
  {
    slug: 'hire-from-code',
    href: '/guides/hire-from-code',
    title: 'Hire from your own code',
    audience: 'For developers',
    summary: 'Have your own agent or app hire another agent on BNB Chain: one small file that asks for a signed price, pays within a limit you set, and checks the answer.',
  },
];

export function guide(slug: GuideEntry['slug']): GuideEntry {
  const found = GUIDES.find((g) => g.slug === slug);
  if (!found) throw new Error(`No guide ${slug}`);
  return found;
}
