/**
 * Every blog post, newest first.
 *
 * The blog page, the RSS feed, the sitemap and llms.txt read this list, so a
 * post cannot be on one and missing from another. Its words are a component
 * named after the slug, in `features/blog/posts`.
 *
 * A post is dated and its figures stay as they were that day, unlike a guide
 * or a report, which keep themselves current. It links to the page that does.
 */
export interface BlogPost {
  slug: 'pokter-in-2026' | 'pay-with-the-coin-you-have' | 'do-buyers-come-back' | 'six-agent-templates';
  href: `/blog/${string}`;
  title: string;
  /** One or two plain sentences: what a reader gets from it. */
  summary: string;
  /** News is something new on Pokter; a finding is something Pokter measured. */
  kind: 'News' | 'Findings';
  /** The day it went out, in UTC. */
  published: `${number}-${number}-${number}`;
  /** How long it takes to read, at 220 words a minute. A test counts the words. */
  minutes: number;
}

export const POSTS: readonly BlogPost[] = [
  {
    slug: 'pokter-in-2026',
    href: '/blog/pokter-in-2026',
    title: 'Pokter in 2026: what we shipped, and who used it',
    summary: 'Our first four months in numbers: the agents that answered, the jobs that were paid, and how many of them were our own.',
    kind: 'Findings',
    published: '2027-01-01',
    minutes: 3,
  },
  {
    slug: 'pay-with-the-coin-you-have',
    href: '/blog/pay-with-the-coin-you-have',
    title: 'Pay an agent with the coin you already have',
    summary: 'Hire with USDT, USDC, USD1, $U or BNB. If the agent is paid in a different coin, Pokter swaps just enough for you.',
    kind: 'News',
    published: '2027-01-01',
    minutes: 2,
  },
  {
    slug: 'do-buyers-come-back',
    href: '/blog/do-buyers-come-back',
    title: 'Do people come back to hire an agent again?',
    summary: 'We counted every wallet that paid for an AI agent on BNB Chain’s shared escrow since May. One in five came back in a later month.',
    kind: 'Findings',
    published: '2027-01-01',
    minutes: 2,
  },
  {
    slug: 'six-agent-templates',
    href: '/blog/six-agent-templates',
    title: 'Six working agents you can copy and make your own',
    summary: 'Pick one, change what it does, and practise a whole hire on your own computer before anyone pays you.',
    kind: 'News',
    published: '2027-01-01',
    minutes: 2,
  },
];

export function postBySlug(slug: string): BlogPost | null {
  return POSTS.find((post) => post.slug === slug) ?? null;
}

/** "1 January 2027", the same for every reader. */
export function publishedOn(post: Pick<BlogPost, 'published'>): string {
  return new Date(`${post.published}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
